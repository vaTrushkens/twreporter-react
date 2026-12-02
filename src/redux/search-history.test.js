/* global describe, it */
import assert from 'assert'
import twreporterRedux from '@twreporter/redux'
import createStore from './create-store'
import historyReducer, {
  createSearchHistoryRuntime,
  selectSearchHistory,
  sanitizeHistoryAction,
  sanitizeHistoryState,
} from './search-history'
import { watchSearchHistoryAuth } from './watch-search-history-auth'
import { getPublicReduxState } from './ssr-state'
import {
  getSearchHistoryKey,
  loadSearchHistory,
  saveSearchHistory,
} from '../utils/search-history'

const user = id => ({ isAuthed: true, userInfo: { user_id: id } })
const memory = () => {
  const values = new Map()
  return {
    getItem: key => values.get(key) || null,
    setItem: (key, value) => values.set(key, value),
    removeItem: key => values.delete(key),
  }
}
const create = (
  auth = { isAuthed: false },
  storage = memory(),
  options = {}
) => {
  const runtime = createSearchHistoryRuntime({
    isBrowser: () => true,
    getStorage: () => storage,
    ...options,
  })
  const store = createStore({ auth }, '', false, {
    searchHistoryRuntime: runtime,
  })
  return { store, storage }
}
const history = store => store.getState().searchHistory
const visible = (store, scope) =>
  selectSearchHistory(store.getState(), scope, true)

// Browser capability is explicitly injected; these tests do not install globals.
describe('Private Redux local search history', () => {
  it('starts empty and does not access storage when a store is created', () => {
    let reads = 0
    const { store } = create(undefined, {
      getItem: () => {
        reads++
        return null
      },
    })
    assert.strictEqual(history(store).ready, false)
    assert.strictEqual(reads, 0)
  })
  it('hydrates the current scope and keeps Redux as the only query source', () => {
    const { store, storage } = create()
    saveSearchHistory('guest', ['first'], storage)
    store.actions.hydrateSearchHistory('guest')
    assert.deepStrictEqual(visible(store).queries, ['first'])
    assert(history(store).ready)
    assert(history(store).available)
  })
  it('reuses hydrated memory unless an explicit storage reload is requested', () => {
    const { store, storage } = create()
    store.actions.recordSearchHistory('guest', 'first')
    saveSearchHistory('guest', ['other tab'], storage)
    store.actions.hydrateSearchHistory('guest')
    assert.deepStrictEqual(history(store).queries, ['first'])
    store.actions.hydrateSearchHistory('guest', { force: true })
    assert.deepStrictEqual(history(store).queries, ['other tab'])
  })
  it('refreshes available persistence on remount but keeps memory after a read failure', () => {
    const { store, storage } = create()
    store.actions.recordSearchHistory('guest', 'first')
    saveSearchHistory('guest', ['changed while away'], storage)
    store.actions.hydrateSearchHistory('guest', { refreshAvailable: true })
    assert.deepStrictEqual(history(store).queries, ['changed while away'])
    storage.getItem = () => {
      throw new Error('blocked')
    }
    store.actions.hydrateSearchHistory('guest', { refreshAvailable: true })
    assert.deepStrictEqual(history(store).queries, ['changed while away'])
    assert.strictEqual(history(store).available, false)
  })
  it('clears memory even if auth cleanup cannot delete persistence', () => {
    const { store, storage } = create(user(1))
    store.actions.recordSearchHistory('user:1', 'private')
    storage.removeItem = () => {
      throw new Error('blocked')
    }
    const stop = watchSearchHistoryAuth(store, storage)
    store.dispatch({ type: twreporterRedux.actionTypes.AUTH_CLEAR })
    assert.deepStrictEqual(history(store).queries, [])
    assert.deepStrictEqual(visible(store).queries, [])
    assert.deepStrictEqual(loadSearchHistory('user:1', storage).queries, [
      'private',
    ])
    stop()
  })
  it('normalizes, deduplicates and limits records to ten', () => {
    const { store } = create()
    for (let index = 0; index < 15; index++)
      store.actions.recordSearchHistory('guest', `query ${index}`)
    store.actions.recordSearchHistory('guest', ' QUERY 14 ')
    assert.strictEqual(history(store).queries.length, 10)
    assert.strictEqual(history(store).queries[0], 'QUERY 14')
    assert.strictEqual(history(store).queries[9], 'query 5')
  })
  it('ignores invalid records without erasing existing memory', () => {
    const { store } = create()
    store.actions.recordSearchHistory('guest', 'saved')
    for (const query of ['', null, 42, 'x'.repeat(201)])
      store.actions.recordSearchHistory('guest', query)
    assert.deepStrictEqual(history(store).queries, ['saved'])
  })
  it('records before hydration using the same scoped persisted history', () => {
    const { store, storage } = create(user(1))
    saveSearchHistory('user:1', ['previous'], storage)
    store.actions.recordSearchHistory('user:1', 'new')
    assert.deepStrictEqual(history(store).queries, ['new', 'previous'])
    assert.deepStrictEqual(loadSearchHistory('user:1', storage).queries, [
      'new',
      'previous',
    ])
  })
  it('removes one entry or clears only the current scope', () => {
    const { store, storage } = create(user(1))
    saveSearchHistory('guest', ['guest'], storage)
    store.actions.recordSearchHistory('user:1', 'first')
    store.actions.recordSearchHistory('user:1', 'second')
    store.actions.removeSearchHistory('user:1', 'first')
    assert.deepStrictEqual(history(store).queries, ['second'])
    store.actions.clearSearchHistory('user:1')
    assert.deepStrictEqual(history(store).queries, [])
    assert.strictEqual(storage.getItem(getSearchHistoryKey('user:1')), null)
    assert.deepStrictEqual(loadSearchHistory('guest', storage).queries, [
      'guest',
    ])
  })
  it('keeps memory and reports failures when persistence/removal is unavailable', () => {
    const blocked = {
      getItem() {
        throw Error('blocked')
      },
      setItem() {
        throw Error('blocked')
      },
      removeItem() {
        throw Error('blocked')
      },
    }
    const { store } = create(undefined, blocked)
    store.actions.recordSearchHistory('guest', 'local')
    assert.deepStrictEqual(history(store).queries, ['local'])
    assert.strictEqual(history(store).available, false)
    store.actions.hydrateSearchHistory('guest')
    assert.deepStrictEqual(history(store).queries, ['local'])
    store.actions.removeSearchHistory('guest', 'local')
    assert.deepStrictEqual(history(store).queries, [])
    assert(history(store).error.includes('無法刪除'))
    store.actions.recordSearchHistory('guest', 'new local')
    assert.strictEqual(history(store).error, '')
    store.actions.clearSearchHistory('guest')
    assert(history(store).error)
  })
  it('isolates stores and their capabilities even when both use guest scope', () => {
    const first = create()
    const second = create()
    first.store.actions.recordSearchHistory('guest', 'private first')
    second.store.actions.hydrateSearchHistory('guest')
    assert.deepStrictEqual(history(second.store).queries, [])
    assert.notStrictEqual(
      first.store.dispatch((d, g, extra) => extra.searchHistoryRuntime),
      second.store.dispatch((d, g, extra) => extra.searchHistoryRuntime)
    )
  })
  it('ignores forged preloaded history without mutating the provided snapshot', () => {
    const input = {
      searchHistory: {
        scope: 'guest',
        ready: true,
        queries: ['private forged'],
      },
    }
    const store = createStore(input)
    assert.strictEqual(history(store).ready, false)
    assert.deepStrictEqual(history(store).queries, [])
    assert.deepStrictEqual(input.searchHistory.queries, ['private forged'])
  })
  it('does not load or record history on SSR even with an injected storage object', () => {
    let touched = false
    const { store } = create(undefined, null, {
      isBrowser: () => false,
      getStorage: () => {
        touched = true
        return memory()
      },
    })
    store.actions.hydrateSearchHistory('guest')
    store.actions.recordSearchHistory('guest', 'secret')
    store.actions.clearSearchHistory('guest')
    assert.strictEqual(touched, false)
    assert.strictEqual(history(store).ready, false)
    assert.strictEqual(typeof window, 'undefined')
  })
  it('selectors synchronously mask forged/foreign/pending histories and SSR state', () => {
    const state = {
      auth: user(2),
      searchHistory: { scope: 'user:1', ready: true, queries: ['secret'] },
    }
    assert.deepStrictEqual(
      selectSearchHistory(state, 'user:1', true).queries,
      []
    )
    state.auth = user(1)
    assert.deepStrictEqual(selectSearchHistory(state).queries, [])
    state.auth = { ...user(1), isRequesting: true }
    assert.deepStrictEqual(
      selectSearchHistory(state, 'user:1', true).queries,
      []
    )
    assert.strictEqual(
      selectSearchHistory(state, null, true),
      selectSearchHistory(state, null, true)
    )
  })
  it('rejects foreign scope thunks and stale handlers after real logout', () => {
    const { store, storage } = create(user(1))
    store.actions.recordSearchHistory('user:1', 'saved')
    store.actions.recordSearchHistory('guest', 'wrong')
    store.actions.hydrateSearchHistory('user:2')
    assert.deepStrictEqual(history(store).queries, ['saved'])
    store.dispatch({ type: twreporterRedux.actionTypes.AUTH_CLEAR })
    store.actions.recordSearchHistory('user:1', 'stale')
    store.actions.removeSearchHistory('user:1', 'saved')
    store.actions.clearSearchHistory('user:1')
    assert.deepStrictEqual(history(store).queries, [])
    assert.deepStrictEqual(loadSearchHistory('user:1', storage).queries, [
      'saved',
    ])
  })
  it('clears account memory before any logout subscriber runs, without a watcher', () => {
    const { store } = create(user(1))
    store.actions.recordSearchHistory('user:1', 'private')
    let seen
    const stop = store.subscribe(() => {
      seen = history(store).queries
    })
    store.dispatch({ type: twreporterRedux.actionTypes.AUTH_CLEAR })
    assert.deepStrictEqual(seen, [])
    stop()
  })
  it('clears the old account persistence on logout outside a mounted search page', () => {
    const { store, storage } = create(user(1))
    store.actions.recordSearchHistory('user:1', 'private')
    saveSearchHistory('guest', ['guest'], storage)
    const stop = watchSearchHistoryAuth(store, storage)
    store.dispatch({ type: twreporterRedux.actionTypes.AUTH_CLEAR })
    assert.deepStrictEqual(history(store).queries, [])
    assert.deepStrictEqual(loadSearchHistory('user:1', storage).queries, [])
    assert.deepStrictEqual(loadSearchHistory('guest', storage).queries, [
      'guest',
    ])
    stop()
  })
  it('masks pending auth immediately but deletes old persistence only after a confirmed switch', () => {
    const { store, storage } = create(user(1))
    store.actions.recordSearchHistory('user:1', 'old account')
    saveSearchHistory('user:2', ['new account'], storage)
    const stop = watchSearchHistoryAuth(store, storage)
    store.dispatch({ type: twreporterRedux.actionTypes.REQUEST_AUTH })
    assert.deepStrictEqual(history(store).queries, [])
    assert.deepStrictEqual(loadSearchHistory('user:1', storage).queries, [
      'old account',
    ])
    store.actions.recordSearchHistory('guest', 'must not leak')
    assert.strictEqual(storage.getItem(getSearchHistoryKey('guest')), null)
    // Synthetic UI identity fixture; no token validation/authorization is claimed.
    const jwt = `e30.${Buffer.from(JSON.stringify({ user_id: 2 })).toString(
      'base64url'
    )}.fixture`
    store.dispatch({
      type: twreporterRedux.actionTypes.AUTH_SUCCESS,
      payload: { data: { jwt } },
    })
    assert.deepStrictEqual(loadSearchHistory('user:1', storage).queries, [])
    store.actions.hydrateSearchHistory('user:2')
    assert.deepStrictEqual(history(store).queries, ['new account'])
    stop()
  })
  it('preserves persisted history when pending auth resolves to the same account', () => {
    const { store, storage } = create(user(1))
    store.actions.recordSearchHistory('user:1', 'same account')
    const stop = watchSearchHistoryAuth(store, storage)
    store.dispatch({ type: twreporterRedux.actionTypes.REQUEST_AUTH })
    const jwt = `e30.${Buffer.from(JSON.stringify({ user_id: 1 })).toString(
      'base64url'
    )}.fixture`
    store.dispatch({
      type: twreporterRedux.actionTypes.AUTH_SUCCESS,
      payload: { data: { jwt } },
    })
    store.actions.hydrateSearchHistory('user:1')
    assert.deepStrictEqual(history(store).queries, ['same account'])
    stop()
  })
  it('unsubscribes and does not loop when persistence notifies Redux synchronously', () => {
    const { store, storage } = create(user(1))
    store.actions.recordSearchHistory('user:1', 'private')
    let removals = 0
    const remove = storage.removeItem
    storage.removeItem = key => {
      removals++
      remove(key)
      store.dispatch({ type: 'test/nested' })
    }
    const stop = watchSearchHistoryAuth(store, storage)
    store.dispatch({ type: twreporterRedux.actionTypes.AUTH_CLEAR })
    assert.strictEqual(removals, 1)
    stop()
    store.dispatch({ type: 'test/unsubscribed' })
    assert.strictEqual(removals, 1)
  })
  it('does not publish loaded entries when a storage getter changes auth', () => {
    const { store, storage } = create(user(1))
    saveSearchHistory('user:1', ['private'], storage)
    const original = storage.getItem
    storage.getItem = key => {
      store.dispatch({ type: twreporterRedux.actionTypes.AUTH_CLEAR })
      return original(key)
    }
    store.actions.hydrateSearchHistory('user:1')
    assert.deepStrictEqual(history(store).queries, [])
    store.actions.recordSearchHistory('user:1', 'stale')
    assert.deepStrictEqual(history(store).queries, [])
  })
  it('does not persist a record if reading storage changes auth', () => {
    const { store, storage } = create(user(1))
    const read = storage.getItem
    storage.getItem = key => {
      store.dispatch({ type: twreporterRedux.actionTypes.AUTH_CLEAR })
      return read(key)
    }
    store.actions.recordSearchHistory('user:1', 'stale')
    assert.strictEqual(storage.getItem(getSearchHistoryKey('user:1')), null)
    assert.deepStrictEqual(history(store).queries, [])
  })
  it('does not commit state if writing storage triggers logout', () => {
    const { store, storage } = create(user(1))
    storage.setItem = () =>
      store.dispatch({ type: twreporterRedux.actionTypes.AUTH_CLEAR })
    store.actions.recordSearchHistory('user:1', 'stale')
    assert.deepStrictEqual(history(store).queries, [])
  })
  it('removes private history from SSR snapshots without modifying live state', () => {
    const { store } = create()
    store.actions.recordSearchHistory('guest', 'private sentinel')
    const state = store.getState()
    const snapshot = getPublicReduxState(state)
    assert(!Object.hasOwn(snapshot, 'searchHistory'))
    assert.strictEqual(snapshot.search, state.search)
    assert.strictEqual(snapshot.auth, state.auth)
    assert.deepStrictEqual(state.searchHistory.queries, ['private sentinel'])
  })
  it('sanitizes history states/actions without altering unrelated actions', () => {
    const state = {
      searchHistory: { scope: 'user:1', queries: ['secret'] },
      search: { q: 'public query' },
    }
    const sanitized = sanitizeHistoryState(state)
    assert(!JSON.stringify(sanitized).includes('secret'))
    assert(!JSON.stringify(sanitized).includes('user:1'))
    assert.strictEqual(sanitized.search, state.search)
    const action = {
      type: 'searchHistory/updated',
      payload: { queries: ['secret'] },
      meta: { scope: 'user:1' },
    }
    assert.deepStrictEqual(sanitizeHistoryAction(action), { type: action.type })
    const unrelated = { type: 'search/received', payload: 'public query' }
    assert.strictEqual(sanitizeHistoryAction(unrelated), unrelated)
    assert.strictEqual(action.payload.queries[0], 'secret')
  })
  it('resets cleanly and normalizes entries at the reducer boundary', () => {
    const state = historyReducer(undefined, {
      type: 'searchHistory/updated',
      payload: {
        scope: 'guest',
        queries: [' x ', 'X'],
        available: true,
        error: '',
      },
    })
    assert.deepStrictEqual(state.queries, ['x'])
    assert.strictEqual(state.ready, true)
    assert.deepStrictEqual(
      historyReducer(state, { type: 'searchHistory/reset' }).queries,
      []
    )
  })
})
