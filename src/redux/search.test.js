/* global describe, it */
import assert from 'assert'
import axios from 'axios'
import nock from 'nock'
import twreporterRedux from '@twreporter/redux'
import createStore from './create-store'
import searchReducer, {
  clearSearchCache,
  createSearchRuntime,
  fetchSearch,
  restoreSearchState,
  selectSearchData,
  selectSearchState,
} from './search'
import { SearchApiError } from '../api/search'
import { SEARCH_CACHE_MAX_ENTRIES, SEARCH_CACHE_TTL } from '../constants/search'
import { getSearchCacheKey } from '../utils/search-query'

const ORIGIN = 'http://search.test'
const data = label => ({ records: [{ id: label }], meta: { total: 1 } })
const deferred = () => {
  let resolvePromise, rejectPromise
  const promise = new Promise((resolve, reject) => {
    resolvePromise = resolve
    rejectPromise = reject
  })
  return { promise, resolve: resolvePromise, reject: rejectPromise }
}

function harness(handler = async params => data(params.q)) {
  let clock = 100000
  const calls = []
  const runtime = createSearchRuntime({
    now: () => clock,
    createApi: ({ apiOrigin }) => ({
      search: (params, options) => {
        calls.push({ apiOrigin, params, options })
        return handler(params, options)
      },
    }),
  })
  const store = createStore({ origins: { api: ORIGIN } }, '', false, {
    searchRuntime: runtime,
  })
  return {
    store,
    calls,
    runtime,
    advance: amount => {
      clock += amount
    },
  }
}

const tick = () => Promise.resolve()

describe('Search Redux state and request lifecycle', () => {
  it('initializes normalized parameters and a serializable empty state', () => {
    const initial = searchReducer(undefined, { type: 'test' })
    assert.strictEqual(initial.params.page, 1)
    assert.strictEqual(initial.status, 'idle')
    assert.deepStrictEqual(JSON.parse(JSON.stringify(initial)), initial)
  })

  it('stores normalized criteria, loading status, results and receipt time', async () => {
    const pending = deferred()
    const { store, calls } = harness(() => pending.promise)
    const request = store.actions.fetchSearch({
      q: ' climate ',
      authors: ['b', 'a'],
      page: 2,
    })
    assert.strictEqual(selectSearchState(store.getState()).status, 'loading')
    await tick()
    assert.strictEqual(calls.length, 1)
    assert.deepStrictEqual(calls[0].params.authors, ['a', 'b'])
    pending.resolve(data('result'))
    assert.deepStrictEqual(await request, data('result'))
    const state = store.getState().search
    assert.strictEqual(state.status, 'succeeded')
    assert.strictEqual(state.params.q, 'climate')
    assert.strictEqual(state.params.page, 2)
    assert.strictEqual(state.cache[state.activeKey].receivedAt, 100000)
    assert.deepStrictEqual(state.pending, {})
    assert.deepStrictEqual(selectSearchData(store.getState()), data('result'))
  })

  it('deduplicates equivalent in-flight requests and returns the shared promise', async () => {
    const pending = deferred()
    const { store, calls } = harness(() => pending.promise)
    const first = store.dispatch(fetchSearch({ authors: ['b', 'a'] }))
    const second = store.dispatch(fetchSearch({ authors: ['a', 'b', 'a'] }))
    assert.strictEqual(first, second)
    await tick()
    assert.strictEqual(calls.length, 1)
    pending.resolve(data('shared'))
    await first
  })

  it('uses the real API adapter with the configured origin and caches its validated response', async () => {
    const result = {
      records: [],
      meta: { total: 0, page: 1, pageSize: 10, totalPages: 0 },
      facets: { categories: [], authors: [], tags: [], types: [] },
    }
    nock.disableNetConnect()
    const scope = nock(ORIGIN)
      .get('/v2/search')
      .query({ q: 'missing' })
      .reply(200, { status: 'success', data: result })
    try {
      const store = createStore({ origins: { api: ORIGIN } })
      await store.actions.fetchSearch({ q: 'missing' })
      await store.actions.fetchSearch({ q: 'missing' })
      assert(scope.isDone())
      assert.deepStrictEqual(selectSearchData(store.getState()), result)
    } finally {
      nock.cleanAll()
      nock.enableNetConnect()
    }
  })

  it('reports a real API response validation failure rather than caching it', async () => {
    nock.disableNetConnect()
    const scope = nock(ORIGIN)
      .get('/v2/search')
      .reply(200, '<html>not an API</html>')
    try {
      const store = createStore({ origins: { api: ORIGIN } })
      await assert.rejects(
        store.actions.fetchSearch({}),
        error => error.code === 'SEARCH_INVALID_RESPONSE'
      )
      assert(scope.isDone())
      assert.strictEqual(store.getState().search.status, 'failed')
      assert.strictEqual(
        store.getState().search.error.code,
        'SEARCH_INVALID_RESPONSE'
      )
      assert.deepStrictEqual(store.getState().search.cache, {})
    } finally {
      nock.cleanAll()
      nock.enableNetConnect()
    }
  })

  it('force-refreshes a completed result even while its cache is fresh', async () => {
    const { store, calls } = harness()
    await store.actions.fetchSearch({ q: 'one' })
    await store.actions.fetchSearch({ q: 'one' }, { force: true })
    assert.strictEqual(calls.length, 2)
  })

  it('joins an in-flight forced refresh instead of selecting its older fresh cache', async () => {
    const pending = deferred()
    let attempts = 0
    const { store } = harness(() =>
      ++attempts === 1 ? Promise.resolve(data('old')) : pending.promise
    )
    await store.actions.fetchSearch({ q: 'one' })
    const refresh = store.actions.fetchSearch({ q: 'one' }, { force: true })
    const repeated = store.actions.fetchSearch({ q: 'one' })
    assert.strictEqual(repeated, refresh)
    assert.strictEqual(store.getState().search.status, 'loading')
    pending.resolve(data('new'))
    await refresh
    assert.deepStrictEqual(selectSearchData(store.getState()), data('new'))
  })

  it('allows a subscriber to synchronously reuse a just-completed result', async () => {
    const { store, calls } = harness()
    let repeated
    let requested = false
    const unsubscribe = store.subscribe(() => {
      if (store.getState().search.status === 'succeeded' && !requested) {
        requested = true
        repeated = store.actions.fetchSearch({ q: 'one' })
      }
    })
    try {
      await store.actions.fetchSearch({ q: 'one' })
      await repeated
      assert.strictEqual(calls.length, 1)
      assert.strictEqual(store.getState().search.status, 'succeeded')
    } finally {
      unsubscribe()
    }
  })

  it('allows a subscriber to retry immediately after failure', async () => {
    let attempts = 0
    const { store } = harness(async () => {
      if (++attempts === 1) throw new Error('first failed')
      return data('retry')
    })
    let repeated
    const unsubscribe = store.subscribe(() => {
      if (store.getState().search.status === 'failed') {
        repeated = store.actions.fetchSearch({ q: 'one' })
      }
    })
    try {
      await assert.rejects(store.actions.fetchSearch({ q: 'one' }))
      await repeated
      assert.strictEqual(attempts, 2)
      assert.strictEqual(store.getState().search.status, 'succeeded')
    } finally {
      unsubscribe()
    }
  })

  it('reuses fresh cache and refreshes exactly at the TTL boundary', async () => {
    const { store, calls, advance } = harness()
    await store.actions.fetchSearch({ q: 'one' })
    advance(SEARCH_CACHE_TTL - 1)
    await store.actions.fetchSearch({ q: 'one' })
    assert.strictEqual(calls.length, 1)
    advance(1)
    await store.actions.fetchSearch({ q: 'one' })
    assert.strictEqual(calls.length, 2)
  })

  it('does not reuse cache entries dated in the future after a clock change', async () => {
    const { store, calls, advance } = harness()
    await store.actions.fetchSearch({ q: 'one' })
    advance(-1)
    await store.actions.fetchSearch({ q: 'one' })
    assert.strictEqual(calls.length, 2)
  })

  it('separates pages, filters and sort orders in cache', async () => {
    const { store, calls } = harness()
    for (const params of [
      { q: 'one' },
      { q: 'one', page: 2 },
      { q: 'one', tags: ['tag'] },
      { q: 'one', sort: 'newest' },
    ]) {
      await store.actions.fetchSearch(params)
    }
    assert.strictEqual(calls.length, 4)
    assert.strictEqual(Object.keys(store.getState().search.cache).length, 4)
    assert(selectSearchData(store.getState(), { q: 'one', page: 2 }))
    assert.strictEqual(
      selectSearchData(store.getState(), { q: 'missing' }),
      null
    )
  })

  it('bounds cache size and evicts the least recently used result', async () => {
    const { store } = harness()
    for (let i = 0; i < SEARCH_CACHE_MAX_ENTRIES; i++)
      await store.actions.fetchSearch({ q: `query-${i}` })
    await store.actions.fetchSearch({ q: 'query-0' })
    await store.actions.fetchSearch({ q: 'extra' })
    const state = store.getState().search
    assert.strictEqual(
      Object.keys(state.cache).length,
      SEARCH_CACHE_MAX_ENTRIES
    )
    assert(state.cache[getSearchCacheKey({ q: 'query-0' })])
    assert.strictEqual(
      state.cache[getSearchCacheKey({ q: 'query-1' })],
      undefined
    )
    assert.strictEqual(
      state.cacheOrder[state.cacheOrder.length - 1],
      getSearchCacheKey({ q: 'extra' })
    )
  })

  it('does not let an older query overwrite the active results or status', async () => {
    const old = deferred()
    const current = deferred()
    const { store } = harness(params =>
      params.q === 'old' ? old.promise : current.promise
    )
    const oldRequest = store.actions.fetchSearch({ q: 'old' })
    const currentRequest = store.actions.fetchSearch({ q: 'current' })
    current.resolve(data('current'))
    await currentRequest
    old.resolve(data('old'))
    await oldRequest
    assert.strictEqual(store.getState().search.params.q, 'current')
    assert.strictEqual(store.getState().search.status, 'succeeded')
    assert.deepStrictEqual(selectSearchData(store.getState()), data('current'))
    assert.deepStrictEqual(
      selectSearchData(store.getState(), { q: 'old' }),
      data('old')
    )
  })

  it('does not surface an old query failure over a newer success', async () => {
    const old = deferred()
    const { store } = harness(params =>
      params.q === 'old' ? old.promise : Promise.resolve(data('current'))
    )
    const previous = store.actions
      .fetchSearch({ q: 'old' })
      .catch(error => error)
    await store.actions.fetchSearch({ q: 'current' })
    old.reject(new SearchApiError('Old failure', 'SEARCH_HTTP_ERROR', 503))
    await previous
    assert.strictEqual(store.getState().search.status, 'succeeded')
    assert.strictEqual(store.getState().search.error, null)
  })

  it('serializes errors but rejects the original promise for callers', async () => {
    const error = new SearchApiError('Unavailable', 'SEARCH_HTTP_ERROR', 503)
    const { store } = harness(async () => {
      throw error
    })
    await assert.rejects(
      store.actions.fetchSearch({ q: 'one' }),
      received => received === error
    )
    assert.deepStrictEqual(store.getState().search.error, {
      message: 'Unavailable',
      code: 'SEARCH_HTTP_ERROR',
      status: 503,
    })
    assert.strictEqual(store.getState().search.status, 'failed')
    assert.deepStrictEqual(
      JSON.parse(JSON.stringify(store.getState().search)),
      store.getState().search
    )
  })

  it('retries failures and does not cache an error as an empty success', async () => {
    let attempts = 0
    const { store } = harness(async () => {
      if (++attempts === 1) throw new Error('first failed')
      return data('retry')
    })
    await assert.rejects(store.actions.fetchSearch({ q: 'one' }))
    assert.deepStrictEqual(store.getState().search.cache, {})
    await store.actions.fetchSearch({ q: 'one' })
    assert.strictEqual(attempts, 2)
    assert.strictEqual(store.getState().search.status, 'succeeded')
  })

  it('retains stale data with a failed status when a refresh fails', async () => {
    let attempts = 0
    const { store, advance } = harness(async () => {
      if (++attempts === 1) return data('stale')
      throw new Error('refresh failed')
    })
    await store.actions.fetchSearch({ q: 'one' })
    advance(SEARCH_CACHE_TTL)
    await assert.rejects(store.actions.fetchSearch({ q: 'one' }))
    assert.strictEqual(store.getState().search.status, 'failed')
    assert.deepStrictEqual(selectSearchData(store.getState()), data('stale'))
  })

  it('force-refreshes fresh data and supersedes a pending request for the same key', async () => {
    const old = deferred()
    const current = deferred()
    let attempts = 0
    const { store, calls } = harness(() =>
      ++attempts === 1 ? old.promise : current.promise
    )
    const previous = store.actions.fetchSearch({ q: 'same' })
    await tick()
    const next = store.actions.fetchSearch({ q: 'same' }, { force: true })
    await tick()
    assert(calls[0].options.cancelToken.reason)
    current.resolve(data('new'))
    await next
    old.resolve(data('old transport ignored cancel'))
    await previous
    assert.deepStrictEqual(selectSearchData(store.getState()), data('new'))
  })

  it('handles explicit cancellation without exposing an error to the UI', async () => {
    const { store } = harness(async () => {
      throw new axios.Cancel('cancelled')
    })
    await assert.rejects(
      store.actions.fetchSearch({ q: 'one' }),
      axios.isCancel
    )
    assert.strictEqual(store.getState().search.status, 'idle')
    assert.strictEqual(store.getState().search.error, null)
    assert.deepStrictEqual(store.getState().search.pending, {})
  })

  it('clears cache/resources and ignores late responses even when cancel is ignored', async () => {
    const pending = deferred()
    const { store, runtime } = harness(() => pending.promise)
    const request = store.actions.fetchSearch({ q: 'one' })
    await tick()
    store.dispatch(clearSearchCache())
    assert.strictEqual(runtime.requests.size, 0)
    pending.resolve(data('obsolete'))
    await request
    assert.strictEqual(store.getState().search.status, 'idle')
    assert.deepStrictEqual(store.getState().search.cache, {})
  })

  it('can start the same query immediately after clearing an in-flight request', async () => {
    const old = deferred()
    let attempts = 0
    const { store } = harness(() =>
      ++attempts === 1 ? old.promise : Promise.resolve(data('new'))
    )
    const request = store.actions.fetchSearch({ q: 'same' })
    await tick()
    store.actions.clearSearchCache()
    await store.actions.fetchSearch({ q: 'same' })
    old.resolve(data('old'))
    await request
    assert.deepStrictEqual(selectSearchData(store.getState()), data('new'))
  })

  it('invalidates cache and in-flight work when the configured API origin changes', async () => {
    const old = deferred()
    let attempts = 0
    const { store, calls } = harness(() =>
      ++attempts === 1 ? old.promise : Promise.resolve(data('new origin'))
    )
    const request = store.actions.fetchSearch({ q: 'same' })
    await tick()
    store.dispatch({
      type: twreporterRedux.actionTypes.origins.update,
      payload: { api: 'http://other.test' },
    })
    assert.strictEqual(selectSearchData(store.getState()), null)
    await store.actions.fetchSearch({ q: 'same' })
    old.resolve(data('old origin'))
    await request
    assert.strictEqual(calls[1].apiOrigin, 'http://other.test')
    assert.deepStrictEqual(
      selectSearchData(store.getState()),
      data('new origin')
    )
  })

  it('does not share pending requests or results between independent SSR stores', async () => {
    const pending = deferred()
    const first = harness(() => pending.promise)
    const second = harness()
    const request = first.store.actions.fetchSearch({ q: 'same' })
    await second.store.actions.fetchSearch({ q: 'same' })
    assert.strictEqual(first.store.getState().search.status, 'loading')
    assert.strictEqual(second.calls.length, 1)
    pending.resolve(data('first store'))
    await request
    assert.deepStrictEqual(
      selectSearchData(first.store.getState()),
      data('first store')
    )
    assert.deepStrictEqual(
      selectSearchData(second.store.getState()),
      data('same')
    )
  })

  it('preserves a serialized SSR cache and avoids an immediate client refetch', async () => {
    const server = harness()
    await server.store.actions.fetchSearch({ q: 'one' })
    const serialized = JSON.parse(JSON.stringify(server.store.getState()))
    let calls = 0
    const runtime = createSearchRuntime({
      now: () => 100001,
      createApi: () => ({
        search: async () => {
          calls++
          return data('new')
        },
      }),
    })
    const client = createStore(serialized, '', false, {
      searchRuntime: runtime,
    })
    await client.actions.fetchSearch({ q: 'one' })
    assert.strictEqual(calls, 0)
    assert.deepStrictEqual(selectSearchData(client.getState()), data('one'))
  })

  it('drops orphaned pending state without mutating the server snapshot', async () => {
    const initial = searchReducer(undefined, { type: 'init' })
    const snapshot = {
      ...initial,
      status: 'loading',
      pending: { key: 'old-id' },
      activeRequestId: 'old-id',
    }
    const restored = restoreSearchState(snapshot)
    assert.strictEqual(restored.status, 'idle')
    assert.deepStrictEqual(restored.pending, {})
    assert.strictEqual(snapshot.status, 'loading')
    assert.strictEqual(snapshot.pending.key, 'old-id')
    assert.strictEqual(restoreSearchState(undefined), undefined)
  })
})
