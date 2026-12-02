import { createSlice } from '@reduxjs/toolkit'
import {
  getBrowserSearchStorage,
  getSearchHistoryKey,
  getSearchHistoryScope,
  loadSearchHistory,
  normalizeSearchHistory,
  saveSearchHistory,
} from '../utils/search-history'

const EMPTY = Object.freeze({
  scope: null,
  queries: Object.freeze([]),
  ready: false,
  available: false,
  error: '',
})
const REMOVAL_ERROR = '無法刪除瀏覽器中的紀錄；重新整理後可能仍會出現先前紀錄。'

const slice = createSlice({
  name: 'searchHistory',
  initialState: EMPTY,
  reducers: {
    updated: (state, action) => ({
      ...action.payload,
      queries: normalizeSearchHistory(action.payload.queries),
      ready: true,
    }),
    reset: () => EMPTY,
  },
})
export default slice.reducer
export const resetSearchHistory = slice.actions.reset

/** Per-store capabilities, never query data. Importing/creating a store does not
 * touch storage. Tests can inject a storage adapter without installing a browser.
 */
export const createSearchHistoryRuntime = ({
  isBrowser = () => typeof window !== 'undefined',
  getStorage = getBrowserSearchStorage,
} = {}) => ({ isBrowser, getStorage })

const allowed = (getState, runtime, scope) =>
  Boolean(
    runtime &&
      runtime.isBrowser() &&
      getSearchHistoryKey(scope) &&
      getSearchHistoryScope(getState().auth) === scope
  )

/** Client-only hydration. A stale callback cannot load another identity's key.
 * @param {string|null} scope Expected current guest/account scope.
 * @param {Object} options force reloads for storage events; refreshAvailable
 * rechecks working storage on mount without discarding unavailable-store memory.
 * @returns {Function} Synchronous thunk; importing/SSR never accesses storage.
 */
export const hydrateSearchHistory = (
  scope,
  { force = false, refreshAvailable = false } = {}
) => (dispatch, getState, { searchHistoryRuntime: runtime }) => {
  if (!allowed(getState, runtime, scope)) return
  const current = getState().searchHistory
  const sameScope = current.scope === scope && current.ready
  if (!force && sameScope && (!refreshAvailable || !current.available)) return
  const loaded = loadSearchHistory(scope, runtime.getStorage())
  if (!allowed(getState, runtime, scope)) return
  // Permission/read failures must not discard the current session's fallback.
  const queries =
    !loaded.available && sameScope ? current.queries : loaded.queries
  dispatch(
    slice.actions.updated({
      scope,
      ...loaded,
      queries,
      error: !loaded.available && sameScope ? current.error : '',
    })
  )
}

const updateHistory = (scope, transform, removing = false) => (
  dispatch,
  getState,
  { searchHistoryRuntime: runtime }
) => {
  if (!allowed(getState, runtime, scope)) return
  const storage = runtime.getStorage()
  const current = getState().searchHistory
  const previous =
    current.scope === scope && current.ready
      ? current.queries
      : loadSearchHistory(scope, storage).queries
  const queries = normalizeSearchHistory(transform(previous))
  // Storage accessors may run application code. Recheck auth before persistence
  // and again before committing state, not only when the UI callback was made.
  if (!allowed(getState, runtime, scope)) return
  const available = saveSearchHistory(scope, queries, storage)
  if (!allowed(getState, runtime, scope)) return
  dispatch(
    slice.actions.updated({
      scope,
      queries,
      available,
      error: removing && !available ? REMOVAL_ERROR : '',
    })
  )
}

export const recordSearchHistory = (scope, query) => {
  const normalized = normalizeSearchHistory([query])
  return normalized.length
    ? updateHistory(scope, previous => [...normalized, ...previous])
    : () => {}
}
export const removeSearchHistory = (scope, query) =>
  updateHistory(
    scope,
    previous => previous.filter(value => value !== query),
    true
  )
export const clearSearchHistory = scope => updateHistory(scope, () => [], true)

/** Stable masked snapshot. The optional browser capability is for pure tests;
 * production selectors never expose history during SSR, even for forged state.
 */
export function selectSearchHistory(
  state,
  scope = getSearchHistoryScope(state.auth),
  isBrowser = typeof window !== 'undefined'
) {
  const history = state.searchHistory
  return isBrowser &&
    scope &&
    scope === getSearchHistoryScope(state.auth) &&
    history &&
    history.scope === scope &&
    history.ready
    ? history
    : EMPTY
}

// These sanitizers protect this private branch, not all existing Redux data
// (e.g. the applied public search query is still part of the search cache/URL).
export const sanitizeHistoryState = state => ({
  ...state,
  searchHistory: '[private browser history]',
})
export const sanitizeHistoryAction = action =>
  action &&
  typeof action.type === 'string' &&
  action.type.startsWith('searchHistory/')
    ? { type: action.type }
    : action
