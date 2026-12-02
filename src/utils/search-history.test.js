/* global describe, it */
import assert from 'assert'
import twreporterRedux from '@twreporter/redux'
import createStore from '../redux/create-store'
import {
  getSearchHistoryScope,
  getSearchHistoryKey,
  normalizeSearchHistory,
  getBrowserSearchStorage,
  loadSearchHistory,
  saveSearchHistory,
} from './search-history'
import { watchSearchHistoryAuth } from '../redux/watch-search-history-auth'

const memory = () => {
  const values = new Map()
  return {
    getItem: key => values.get(key) || null,
    setItem: (key, value) => values.set(key, value),
    removeItem: key => values.delete(key),
    values,
  }
}
const user = id => ({ isAuthed: true, userInfo: { user_id: id } })

describe('Local search history contract and privacy', () => {
  it('uses stable account IDs and separates anonymous history', () => {
    assert.strictEqual(getSearchHistoryScope(), 'guest')
    assert.strictEqual(getSearchHistoryScope(user(42)), 'user:42')
    assert.strictEqual(getSearchHistoryScope(user('reader-1')), 'user:reader-1')
    assert.notStrictEqual(
      getSearchHistoryKey('guest'),
      getSearchHistoryKey('user:42')
    )
  })
  it('disables history during auth loading or without a valid authenticated identity', () => {
    for (const auth of [
      { isRequesting: true },
      { isAuthed: true },
      user(''),
      user('name@example.test'),
      user(NaN),
      user(-1),
      user({}),
    ]) {
      assert.strictEqual(getSearchHistoryScope(auth), null)
    }
    for (const scope of [null, {}, '', 'user:', 'user:a/b'])
      assert.strictEqual(getSearchHistoryKey(scope), null)
  })
  it('normalizes query text, rejects malformed entries and deduplicates case-insensitively', () => {
    assert.deepStrictEqual(
      normalizeSearchHistory([
        null,
        42,
        {},
        '',
        ' Climate ',
        'climate',
        '台灣',
        '台灣',
        'a\nb',
      ]),
      ['Climate', '台灣', 'a b']
    )
    assert.deepStrictEqual(normalizeSearchHistory({ queries: ['climate'] }), [])
  })
  it('limits history to 10 recent queries and supports Unicode code points', () => {
    assert.strictEqual(
      normalizeSearchHistory(Array.from({ length: 30 }, (_, i) => `Query ${i}`))
        .length,
      10
    )
    assert.deepStrictEqual(
      normalizeSearchHistory(['😀'.repeat(200), 'x'.repeat(201)]),
      ['😀'.repeat(200)]
    )
  })
  it('does not access browser globals during SSR', () => {
    assert.strictEqual(typeof window, 'undefined')
    assert.strictEqual(getBrowserSearchStorage(), null)
    assert.deepStrictEqual(loadSearchHistory('guest'), {
      queries: [],
      available: false,
    })
    assert.strictEqual(saveSearchHistory('guest', ['climate']), false)
  })
  it('persists only versioned query strings and reads the same normalized list', () => {
    const storage = memory()
    assert(
      saveSearchHistory('guest', [' climate ', 'CLIMATE', '台灣'], storage)
    )
    assert.deepStrictEqual(
      JSON.parse(storage.getItem(getSearchHistoryKey('guest'))),
      { version: 1, queries: ['climate', '台灣'] }
    )
    assert.deepStrictEqual(loadSearchHistory('guest', storage), {
      queries: ['climate', '台灣'],
      available: true,
    })
  })
  it('keeps guest and different account histories isolated without copying', () => {
    const storage = memory()
    saveSearchHistory('guest', ['guest query'], storage)
    saveSearchHistory('user:1', ['private one'], storage)
    saveSearchHistory('user:2', ['private two'], storage)
    assert.deepStrictEqual(loadSearchHistory('user:1', storage).queries, [
      'private one',
    ])
    assert.deepStrictEqual(loadSearchHistory('user:2', storage).queries, [
      'private two',
    ])
    assert.deepStrictEqual(loadSearchHistory('guest', storage).queries, [
      'guest query',
    ])
  })
  it('ignores malformed JSON, wrong versions and non-array query data', () => {
    const storage = memory()
    for (const raw of [
      '{',
      'null',
      '[]',
      '{"version":2,"queries":["secret"]}',
      '{"version":1,"queries":{}}',
    ]) {
      storage.setItem(getSearchHistoryKey('guest'), raw)
      assert.deepStrictEqual(loadSearchHistory('guest', storage), {
        queries: [],
        available: true,
      })
    }
  })
  it('rejects oversized stored payloads before parsing', () => {
    const storage = memory()
    storage.setItem(getSearchHistoryKey('guest'), 'x'.repeat(32769))
    assert.deepStrictEqual(loadSearchHistory('guest', storage).queries, [])
  })
  it('catches read, quota and removal failures without throwing', () => {
    const blocked = {
      getItem: () => {
        throw new Error('blocked')
      },
      setItem: () => {
        throw new Error('quota')
      },
      removeItem: () => {
        throw new Error('blocked')
      },
    }
    assert.deepStrictEqual(loadSearchHistory('guest', blocked), {
      queries: [],
      available: false,
    })
    assert.strictEqual(saveSearchHistory('guest', ['climate'], blocked), false)
    assert.strictEqual(saveSearchHistory('guest', [], blocked), false)
  })
  it('clears only the selected history key and rejects invalid scopes', () => {
    const storage = memory()
    saveSearchHistory('guest', ['guest'], storage)
    saveSearchHistory('user:1', ['private'], storage)
    assert(saveSearchHistory('user:1', [], storage))
    assert.strictEqual(storage.getItem(getSearchHistoryKey('user:1')), null)
    assert.deepStrictEqual(loadSearchHistory('guest', storage).queries, [
      'guest',
    ])
    assert.strictEqual(saveSearchHistory(null, ['secret'], storage), false)
    assert.deepStrictEqual(loadSearchHistory(null, storage).queries, [])
  })
  it('clears account history on real Redux logout even without a mounted search page', () => {
    const storage = memory()
    saveSearchHistory('user:42', ['private'], storage)
    saveSearchHistory('guest', ['guest'], storage)
    const store = createStore({ auth: user(42) })
    const unsubscribe = watchSearchHistoryAuth(store, storage)
    store.dispatch({ type: twreporterRedux.actionTypes.AUTH_CLEAR })
    assert.deepStrictEqual(loadSearchHistory('user:42', storage).queries, [])
    assert.deepStrictEqual(loadSearchHistory('guest', storage).queries, [
      'guest',
    ])
    unsubscribe()
  })
  it('ignores transient auth loading, but clears the previous account on an identity switch', () => {
    const storage = memory()
    let auth = user(1)
    let notify
    const store = {
      getState: () => ({ auth }),
      subscribe: callback => {
        notify = callback
        return () => {
          notify = null
        }
      },
    }
    saveSearchHistory('user:1', ['private one'], storage)
    saveSearchHistory('user:2', ['private two'], storage)
    const unsubscribe = watchSearchHistoryAuth(store, storage)
    auth = { isRequesting: true }
    notify()
    assert.deepStrictEqual(loadSearchHistory('user:1', storage).queries, [
      'private one',
    ])
    auth = user(2)
    notify()
    assert.deepStrictEqual(loadSearchHistory('user:1', storage).queries, [])
    assert.deepStrictEqual(loadSearchHistory('user:2', storage).queries, [
      'private two',
    ])
    unsubscribe()
    assert.strictEqual(notify, null)
  })
})
