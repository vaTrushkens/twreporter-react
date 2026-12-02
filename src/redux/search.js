import { createSlice } from '@reduxjs/toolkit'
import axios from 'axios'
import { createSearchApi } from '../api/search'
import { SEARCH_CACHE_MAX_ENTRIES, SEARCH_CACHE_TTL } from '../constants/search'
import { getSearchCacheKey, normalizeSearchParams } from '../utils/search-query'

const initialState = () => ({
  origin: null,
  generation: 0,
  params: normalizeSearchParams(),
  activeKey: null,
  activeRequestId: null,
  status: 'idle',
  error: null,
  pending: {},
  cache: {},
  cacheOrder: [],
})

function touchCache(state, key) {
  state.cacheOrder = state.cacheOrder.filter(item => item !== key)
  state.cacheOrder.push(key)
  while (state.cacheOrder.length > SEARCH_CACHE_MAX_ENTRIES) {
    delete state.cache[state.cacheOrder.shift()]
  }
}

function isCurrentRequest(state, payload) {
  return (
    state.origin === payload.origin &&
    state.generation === payload.generation &&
    state.pending[payload.key] === payload.requestId
  )
}

const slice = createSlice({
  name: 'search',
  initialState: initialState(),
  reducers: {
    scopeChanged: (state, { payload }) => ({
      ...initialState(),
      origin: payload,
      generation: state.generation + 1,
    }),
    cleared: state => ({
      ...initialState(),
      origin: state.origin,
      generation: state.generation + 1,
    }),
    cacheSelected(state, { payload }) {
      state.params = payload.params
      state.activeKey = payload.key
      state.activeRequestId = null
      state.status = 'succeeded'
      state.error = null
      touchCache(state, payload.key)
    },
    requestStarted(state, { payload }) {
      state.params = payload.params
      state.activeKey = payload.key
      state.activeRequestId = payload.requestId
      state.status = 'loading'
      state.error = null
      state.pending[payload.key] = payload.requestId
    },
    requestSucceeded(state, { payload }) {
      if (!isCurrentRequest(state, payload)) return
      delete state.pending[payload.key]
      state.cache[payload.key] = {
        data: payload.data,
        receivedAt: payload.receivedAt,
      }
      touchCache(state, payload.key)
      if (
        state.activeKey === payload.key &&
        state.activeRequestId === payload.requestId
      ) {
        state.activeRequestId = null
        state.status = 'succeeded'
        state.error = null
      }
    },
    requestFailed(state, { payload }) {
      if (!isCurrentRequest(state, payload)) return
      delete state.pending[payload.key]
      if (
        state.activeKey === payload.key &&
        state.activeRequestId === payload.requestId
      ) {
        state.activeRequestId = null
        state.status = payload.cancelled ? 'idle' : 'failed'
        state.error = payload.cancelled ? null : payload.error
      }
    },
  },
})

export default slice.reducer

/**
 * Nonserializable request resources belong to one store, never module-level state.
 * Tests can inject the clock/API factory. No browser globals or timers are needed.
 */
export function createSearchRuntime({
  now = Date.now,
  createApi = createSearchApi,
} = {}) {
  return { now, createApi, requests: new Map(), nextRequestId: 0 }
}

/** Drop orphaned requests when creating a client store from serialized SSR data. */
export function restoreSearchState(state) {
  if (!state) return undefined
  return {
    ...state,
    pending: {},
    activeRequestId: null,
    status: state.status === 'loading' ? 'idle' : state.status,
  }
}

function cancelAll(runtime) {
  runtime.requests.forEach(task => task.source.cancel('Search scope cleared'))
  runtime.requests.clear()
}

function serializableError(error) {
  return {
    message:
      typeof error.message === 'string' ? error.message : 'Search failed',
    code:
      typeof error.code === 'string'
        ? error.code
        : 'SEARCH_CONFIGURATION_ERROR',
    status: Number.isInteger(error.status) ? error.status : null,
  }
}

/**
 * Fetch applied URL criteria. Equivalent requests share a promise within a store;
 * different pages/filters have separate cache entries. A force refresh cancels an
 * older request for the same key. Older queries may populate their own cache, but
 * cannot overwrite the active query's status. Failed refreshes retain stale data
 * alongside `status: failed`; callers must render that status, not claim success.
 *
 * @param {Object} input Internal SearchParams, not raw query parameters.
 * @param {Object} [options]
 * @param {boolean} [options.force=false] Bypass TTL and supersede the same pending request.
 * @returns {Function} Thunk resolving to API data, rejecting on failure/cancellation.
 */
export function fetchSearch(input, { force = false } = {}) {
  return (dispatch, getState, { searchRuntime: runtime }) => {
    const params = normalizeSearchParams(input)
    const key = getSearchCacheKey(params)
    const origin = getState().origins.api
    if (getState().search.origin !== origin) {
      cancelAll(runtime)
      dispatch(slice.actions.scopeChanged(origin))
    }
    const state = getState().search
    const now = runtime.now()
    const cached = state.cache[key]
    const existing = runtime.requests.get(key)
    // A pending refresh takes precedence over its still-fresh older cache entry.
    // Also reject future timestamps if server/client clocks differ after SSR.
    if (
      !force &&
      !existing &&
      cached &&
      now >= cached.receivedAt &&
      now - cached.receivedAt < SEARCH_CACHE_TTL
    ) {
      dispatch(slice.actions.cacheSelected({ key, params }))
      return Promise.resolve(cached.data)
    }
    if (!force && existing) {
      dispatch(
        slice.actions.requestStarted({
          key,
          params,
          requestId: existing.requestId,
        })
      )
      return existing.promise
    }
    if (existing) {
      existing.source.cancel('Search request superseded')
      runtime.requests.delete(key)
    }
    const requestId = `search-${++runtime.nextRequestId}`
    const source = axios.CancelToken.source()
    const context = { key, origin, generation: state.generation, requestId }
    dispatch(slice.actions.requestStarted({ key, params, requestId }))
    const task = { requestId, source, promise: null }
    const releaseTask = () => {
      if (runtime.requests.get(key) === task) runtime.requests.delete(key)
    }
    task.promise = Promise.resolve()
      .then(() =>
        runtime
          .createApi({ apiOrigin: origin })
          .search(params, { cancelToken: source.token })
      )
      .then(
        data => {
          // Subscribers may synchronously request this query again on success.
          releaseTask()
          dispatch(
            slice.actions.requestSucceeded({
              ...context,
              data,
              receivedAt: runtime.now(),
            })
          )
          return data
        },
        error => {
          releaseTask()
          const cancelled = axios.isCancel(error)
          dispatch(
            slice.actions.requestFailed({
              ...context,
              cancelled,
              error: cancelled ? null : serializableError(error),
            })
          )
          throw error
        }
      )
    runtime.requests.set(key, task)
    return task.promise
  }
}

/** Explicit reset also invalidates responses from transports that ignore cancel. */
export function clearSearchCache() {
  return (dispatch, getState, { searchRuntime }) => {
    cancelAll(searchRuntime)
    return dispatch(slice.actions.cleared())
  }
}

export const selectSearchState = state => state.search

/** Select cached data for applied criteria; fetchSearch is responsible for TTL. */
export function selectSearchData(state, input) {
  if (state.search.origin !== state.origins.api) return null
  const key =
    input === undefined ? state.search.activeKey : getSearchCacheKey(input)
  const entry = state.search.cache[key]
  return entry ? entry.data : null
}
