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

const rootReducer = (reducers = packageReducers, localSearch = searchReducer) =>
  combineReducers({
    ...reducers,
    [receiptApi.reducerPath]: receiptApi.reducer,
    search: localSearch,
  })

/**
 * Shared browser/SSR factory compatible with @twreporter/redux 8.5.0's factory.
 * Retains its complete reducer map, receipt RTK Query middleware, cookie-aware
 * thunk HTTP client and bound actions. This adapter must be retested when the
 * package changes. Do not replace it with the package's incomplete public map.
 *
 * @param {Object} [initialState={}] Serialized application state.
 * @param {string} [cookie=''] Incoming cookie header for existing SSR actions.
 * @param {boolean} [isDev=false] Redux DevTools and reducer HMR.
 * @param {Object} [options] Optional runtime injection for deterministic tests.
 * @returns {Object} Redux store with existing and search actions bound.
 */
export default function createStore(
  initialState = {},
  cookie = '',
  isDev = false,
  { searchRuntime = createSearchRuntime() } = {}
) {
  const httpClientWithToken = cookie
    ? axios.create({ headers: { cookie } })
    : axios.create({ withCredentials: true })
  const preloadedState = initialState.search
    ? { ...initialState, search: restoreSearchState(initialState.search) }
    : initialState
  const store = configureStore({
    reducer: rootReducer(),
    preloadedState,
    middleware: getDefaultMiddleware =>
      getDefaultMiddleware({
        thunk: { extraArgument: { httpClientWithToken, searchRuntime } },
      }).concat(receiptApi.middleware),
    devTools: isDev,
  })
  store.actions = bindActionCreators(
    { ...twreporterRedux.actions, fetchSearch, clearSearchCache },
    store.dispatch
  )

  if (isDev && module.hot) {
    module.hot.accept(['@twreporter/redux/lib/reducers', './search'], () => {
      store.replaceReducer(
        rootReducer(
          require('@twreporter/redux/lib/reducers').default,
          require('./search').default
        )
      )
    })
  }
  return store
}
