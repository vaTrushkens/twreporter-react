/* global describe, it */
import assert from 'assert'
import twreporterRedux from '@twreporter/redux'
import receiptApi from '@twreporter/redux/lib/actions/receipt'
import createStore from './create-store'
import { createSearchRuntime } from './search'
import initReduxStoreMiddleware from '../express/middlewares/init-redux-store'

const ORIGIN = 'http://search.test'

describe('Shared Redux store adapter', () => {
  it('preserves every package state branch, including receipt RTK Query', () => {
    const initial = { origins: { api: ORIGIN } }
    const original = twreporterRedux.createStore(initial)
    const store = createStore(initial)
    const { search, searchHistory, ...existing } = store.getState()
    assert.strictEqual(searchHistory.ready, false)
    assert.deepStrictEqual(existing, original.getState())
    assert.strictEqual(search.status, 'idle')
    assert(store.getState().authorsList)
    assert(store.getState().bookmarks)
    assert(store.getState()[receiptApi.reducerPath])
  })

  it('preserves the complete bound package actions and adds search actions', () => {
    const store = createStore({ origins: { api: ORIGIN } })
    Object.keys(twreporterRedux.actions).forEach(name => {
      assert.strictEqual(typeof store.actions[name], 'function', name)
    })
    assert.strictEqual(typeof store.actions.fetchSearch, 'function')
    assert.strictEqual(typeof store.actions.clearSearchCache, 'function')
    for (const name of [
      'hydrateSearchHistory',
      'recordSearchHistory',
      'removeSearchHistory',
      'clearSearchHistory',
      'resetSearchHistory',
    ])
      assert.strictEqual(typeof store.actions[name], 'function', name)
    store.dispatch({
      type: twreporterRedux.actionTypes.origins.update,
      payload: { api: 'http://other.test' },
    })
    assert.strictEqual(store.getState().origins.api, 'http://other.test')
  })

  it('preserves cookie forwarding for existing SSR thunks and browser credentials', () => {
    const serverStore = createStore({}, 'session=demo')
    const browserStore = createStore()
    const serverClient = serverStore.dispatch(
      (dispatch, getState, extra) => extra.httpClientWithToken
    )
    const browserClient = browserStore.dispatch(
      (dispatch, getState, extra) => extra.httpClientWithToken
    )
    assert.strictEqual(serverClient.defaults.headers.cookie, 'session=demo')
    assert.strictEqual(browserClient.defaults.withCredentials, true)
    assert.strictEqual(browserClient.defaults.headers.cookie, undefined)
  })

  it('keeps authorization reducers and preloaded user state intact', () => {
    const baseline = twreporterRedux.createStore()
    const auth = {
      ...baseline.getState().auth,
      isAuthed: true,
      accessToken: 'demo',
      userInfo: { user_id: 42 },
    }
    const store = createStore({ auth })
    assert.deepStrictEqual(store.getState().auth, auth)
    store.dispatch({ type: twreporterRedux.actionTypes.AUTH_CLEAR })
    baseline.dispatch({ type: twreporterRedux.actionTypes.AUTH_CLEAR })
    assert.deepStrictEqual(store.getState().auth, baseline.getState().auth)
  })

  it('keeps receipt middleware registered and query cache actions functional', async () => {
    const store = createStore({ origins: { api: ORIGIN } })
    const params = { year: 2026, email: 'reader@example.test', jwt: 'demo' }
    try {
      // Upsert exercises RTK Query lifecycle/middleware without a network request.
      await store.dispatch(
        receiptApi.util.upsertQueryData(
          'getYearlyReceipt',
          params,
          'cached-receipt'
        )
      )
      const result = receiptApi.endpoints.getYearlyReceipt.select(params)(
        store.getState()
      )
      assert.strictEqual(result.status, 'fulfilled')
      assert.strictEqual(result.data, 'cached-receipt')
      assert.strictEqual(
        store.getState().receiptApi.config.middlewareRegistered,
        true
      )
    } finally {
      store.dispatch(receiptApi.util.resetApiState())
    }
  })

  it('creates a fresh request runtime per store, not shared SSR resources', () => {
    const first = createStore()
    const second = createStore()
    const getRuntime = store =>
      store.dispatch((dispatch, getState, extra) => extra.searchRuntime)
    assert.notStrictEqual(getRuntime(first), getRuntime(second))
    assert.notStrictEqual(
      getRuntime(first).requests,
      getRuntime(second).requests
    )
  })

  it('allows deterministic search dependencies without changing package thunk extras', () => {
    const runtime = createSearchRuntime({ now: () => 123 })
    const store = createStore({}, '', false, { searchRuntime: runtime })
    const extra = store.dispatch(
      (dispatch, getState, dependencies) => dependencies
    )
    assert.strictEqual(extra.searchRuntime, runtime)
    assert.strictEqual(typeof extra.httpClientWithToken.get, 'function')
  })

  it('installs the shared factory in the SSR middleware with request-local cookies', async () => {
    const request = {
      get: name => (name === 'cookie' ? 'session=ssr-demo' : undefined),
    }
    const middleware = initReduxStoreMiddleware('test', {
      releaseBranch: 'master',
    })
    await new Promise((resolve, reject) => {
      middleware(request, {}, error => (error ? reject(error) : resolve()))
    })
    const store = request.test.reduxStore
    assert.strictEqual(store.getState().search.status, 'idle')
    assert.strictEqual(store.getState().origins.api, 'http://localhost:8080')
    assert.strictEqual(
      store.dispatch(
        (dispatch, getState, extra) =>
          extra.httpClientWithToken.defaults.headers.cookie
      ),
      'session=ssr-demo'
    )
  })
})
