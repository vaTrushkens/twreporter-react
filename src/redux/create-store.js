import {
  bindActionCreators,
  combineReducers,
  configureStore,
} from '@reduxjs/toolkit'
import axios from 'axios'
import twreporterRedux from '@twreporter/redux'
// Keep all private package imports in this adapter. The public reducers export
// omits authors, bookmarks and other branches; using it would drop existing state.
import packageReducers from '@twreporter/redux/lib/reducers'
import receiptApi from '@twreporter/redux/lib/actions/receipt'
import searchReducer, {
  clearSearchCache,
  createSearchRuntime,
  fetchSearch,
  restoreSearchState,
} from './search'
import historyReducer, {
  clearSearchHistory,
  createSearchHistoryRuntime,
  hydrateSearchHistory,
  recordSearchHistory,
  removeSearchHistory,
  resetSearchHistory,
  sanitizeHistoryAction,
  sanitizeHistoryState,
} from './search-history'
import { getSearchHistoryScope } from '../utils/search-history'

const rootReducer = (
  reducers = packageReducers,
  localSearch = searchReducer,
  localHistory = historyReducer
) => {
  const combined = combineReducers({
    ...reducers,
    [receiptApi.reducerPath]: receiptApi.reducer,
    search: localSearch,
    searchHistory: localHistory,
  })
  return (state, action) => {
    const next = combined(state, action)
    // Clear identity-mismatched data before subscribers/DevTools see the state,
    // not in a later React effect. Pending auth cannot expose the old account.
    const scope = getSearchHistoryScope(next.auth)
    return next.searchHistory.scope !== null &&
      next.searchHistory.scope !== scope
      ? {
          ...next,
          searchHistory: localHistory(undefined, resetSearchHistory()),
        }
      : next
  }
}

/**
 * Shared browser/SSR factory compatible with @twreporter/redux 8.5.0's factory.
 * Retains its complete reducer map, receipt RTK Query middleware, cookie-aware
 * thunk HTTP client and bound actions. This adapter must be retested when the
 * package changes. Do not replace it with the package's incomplete public map.
 *
 * @param {Object} [initialState={}] Serialized public state; private history ignored.
 * @param {string} [cookie=''] Incoming cookie header for existing SSR actions.
 * @param {boolean} [isDev=false] Sanitized Redux DevTools and reducer HMR.
 * @param {Object} [options] Optional per-store dependencies for deterministic tests.
 * @returns {Object} Redux store with existing, search and local-history actions.
 */
export default function createStore(
  initialState = {},
  cookie = '',
  isDev = false,
  {
    searchRuntime = createSearchRuntime(),
    searchHistoryRuntime = createSearchHistoryRuntime(),
  } = {}
) {
  const httpClientWithToken = cookie
    ? axios.create({ headers: { cookie } })
    : axios.create({ withCredentials: true })
  // Never trust/restore browser history from an SSR or other preloaded snapshot.
  const publicState = { ...initialState }
  delete publicState.searchHistory
  const preloadedState = publicState.search
    ? { ...publicState, search: restoreSearchState(publicState.search) }
    : publicState
  const store = configureStore({
    reducer: rootReducer(),
    preloadedState,
    middleware: getDefaultMiddleware =>
      getDefaultMiddleware({
        thunk: {
          extraArgument: {
            httpClientWithToken,
            searchRuntime,
            searchHistoryRuntime,
          },
        },
      }).concat(receiptApi.middleware),
    devTools: isDev
      ? {
          stateSanitizer: sanitizeHistoryState,
          actionSanitizer: sanitizeHistoryAction,
        }
      : false,
  })
  store.actions = bindActionCreators(
    {
      ...twreporterRedux.actions,
      fetchSearch,
      clearSearchCache,
      hydrateSearchHistory,
      recordSearchHistory,
      removeSearchHistory,
      clearSearchHistory,
      resetSearchHistory,
    },
    store.dispatch
  )

  if (isDev && module.hot) {
    module.hot.accept(
      ['@twreporter/redux/lib/reducers', './search', './search-history'],
      () => {
        store.replaceReducer(
          rootReducer(
            require('@twreporter/redux/lib/reducers').default,
            require('./search').default,
            require('./search-history').default
          )
        )
      }
    )
  }
  return store
}
