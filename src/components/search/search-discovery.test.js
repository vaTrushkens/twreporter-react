/* global describe, it, beforeEach, afterEach, after */
import assert from 'assert'
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { Simulate } from 'react-dom/test-utils'
import axios from 'axios'
import { Router } from 'react-router-dom'
import { createMemoryHistory } from 'history'
import { Provider } from 'react-redux'
import { HelmetProvider } from 'react-helmet-async'
import twreporterRedux from '@twreporter/redux'
import useSearchHistory from '../../hooks/use-search-history'
import SearchBox from './SearchBox'
import Search from '../../containers/Search'
import createStore from '../../redux/create-store'
import { createSearchRuntime } from '../../redux/search'
import {
  createLocalSearchIndex,
  searchLocalIndex,
} from '../../utils/local-search'
import {
  parseSearchQuery,
  serializeSearchQuery,
} from '../../utils/search-query'
import {
  getSearchHistoryKey,
  loadSearchHistory,
  saveSearchHistory,
} from '../../utils/search-history'
import { watchSearchHistoryAuth } from '../../redux/watch-search-history-auth'
import restoreSearchTestDom from '../../test/setup-search-dom'

const ORIGIN = 'http://search.test'
const NOW = Date.parse('2026-12-02T04:00:00Z')
const index = createLocalSearchIndex(
  Array.from({ length: 12 }, (_, i) => ({
    id: String(i),
    slug: `post-${i}`,
    state: 'published',
    style: 'article',
    title: `Climate article ${i}`,
    published_date: '2026-01-01T00:00:00Z',
    content: { html: '<p>Policy body</p>' },
    tags: [{ id: 'environment', name: 'Environment' }],
    writers: [],
  }))
)
const response = (queries, extra = {}) => ({
  data: {
    status: 'success',
    data: {
      records: queries.map(query => ({ query })),
      meta: { total: queries.length, ...extra },
    },
  },
})
const deferred = () => {
  let complete
  const promise = new Promise(resolve => {
    complete = resolve
  })
  return { promise, resolve: complete }
}

// Separate process: bootstrap jsdom before ReactDOM/Helmet; never run with SSR tests.
describe('Search discovery and local history DOM interactions', () => {
  let host, root, requests, transport, originalGet, submitted, unsubscribe
  const storageDescriptor = Object.getOwnPropertyDescriptor(
    window,
    'localStorage'
  )
  beforeEach(() => {
    window.localStorage.clear()
    host = document.createElement('div')
    document.body.appendChild(host)
    root = createRoot(host)
    requests = []
    submitted = []
    originalGet = axios.get
    // API adapter/validation stays real; only the HTTP transport is replaced.
    transport = async url =>
      url.includes('/popular')
        ? response(['台灣', '人權'], { demo: true, source: 'demo-fixture' })
        : response(['Climate policy', 'Climate change'])
    axios.get = (url, config) => {
      requests.push({ url, config })
      return transport(url, config)
    }
  })
  afterEach(async () => {
    if (root)
      await act(async () => {
        root.unmount()
      })
    if (unsubscribe) unsubscribe()
    unsubscribe = null
    host.remove()
    axios.get = originalGet
    Object.defineProperty(window, 'localStorage', storageDescriptor)
  })
  after(() => restoreSearchTestDom())
  const wait = async ms => {
    await act(async () => {
      await new Promise(resolve => setTimeout(resolve, ms))
    })
  }
  const input = () => host.querySelector('input[name="q"]')
  const options = () => Array.from(host.querySelectorAll('[role="option"]'))
  const type = async value => {
    await act(async () => {
      Simulate.change(input(), { target: { value } })
    })
  }
  const focus = async () => {
    await act(async () => {
      input().focus()
    })
  }
  const key = async (value, extra = {}) => {
    await act(async () => {
      Simulate.keyDown(input(), { key: value, ...extra })
    })
  }
  const click = async element => {
    await act(async () => {
      element.dispatchEvent(
        new window.MouseEvent('click', {
          bubbles: true,
          cancelable: true,
          button: 0,
        })
      )
    })
  }
  const submit = async () => {
    await act(async () => {
      host
        .querySelector('form[role="search"]')
        .dispatchEvent(
          new window.Event('submit', { bubbles: true, cancelable: true })
        )
    })
  }
  async function box(value = '', apiOrigin = ORIGIN) {
    await act(async () => {
      root.render(
        <SearchBox
          value={value}
          apiOrigin={apiOrigin}
          onSearch={q => submitted.push(q)}
        />
      )
    })
  }
  async function page(params = {}, auth) {
    const runtime = createSearchRuntime({
      now: () => NOW,
      createApi: () => ({
        search: async applied => searchLocalIndex(index, applied, { now: NOW }),
      }),
    })
    const store = createStore(
      { origins: { api: ORIGIN }, ...(auth ? { auth } : {}) },
      '',
      false,
      { searchRuntime: runtime }
    )
    unsubscribe = watchSearchHistoryAuth(store)
    await store.actions.fetchSearch(params)
    const history = createMemoryHistory({
      initialEntries: ['/search' + serializeSearchQuery(params)],
    })
    await act(async () => {
      root.render(
        <Router history={history}>
          <Provider store={store}>
            <HelmetProvider>
              <Search />
            </HelmetProvider>
          </Provider>
        </Router>
      )
    })
    return { store, history }
  }

  it('does not request discovery or record history merely on mount', async () => {
    await page({ q: 'climate' })
    await wait(330)
    assert.strictEqual(requests.length, 0)
    assert.deepStrictEqual(loadSearchHistory('guest').queries, [])
  })
  it('debounces for 300ms and requests only the latest draft', async () => {
    await box()
    await type('cli')
    await wait(60)
    assert.strictEqual(requests.length, 0)
    await type('clim')
    await type('climate')
    await wait(340)
    assert.strictEqual(requests.length, 1)
    assert(requests[0].url.endsWith('/suggestions?q=climate'))
    assert.deepStrictEqual(options().map(option => option.textContent), [
      'Climate policy',
      'Climate change',
    ])
    assert.deepStrictEqual(submitted, [])
  })
  it('normalizes, deduplicates and limits discovery options to eight', async () => {
    transport = async () =>
      response([
        ' Climate ',
        'climate',
        ' ',
        ...Array.from({ length: 20 }, (_, i) => `Suggestion ${i}`),
      ])
    await box('climate')
    await focus()
    await wait(340)
    assert.strictEqual(options().length, 8)
    assert.strictEqual(options()[0].textContent, 'Climate')
    assert.strictEqual(
      new Set(options().map(option => option.textContent.toLowerCase())).size,
      8
    )
  })

  it('records the normalized applied query rather than an oversized raw draft', async () => {
    const { history } = await page()
    await type('  ' + '😀'.repeat(205) + '  ')
    await submit()
    const applied = '😀'.repeat(200)
    assert.strictEqual(parseSearchQuery(history.location.search).q, applied)
    assert.strictEqual(input().value, applied)
    assert.deepStrictEqual(loadSearchHistory('guest').queries, [applied])
  })

  it('counts Unicode code points, not UTF-16 units, for the three-character minimum', async () => {
    await box()
    await type('😀台')
    await wait(330)
    assert.strictEqual(requests.length, 0)
    await type('😀台灣')
    await wait(340)
    assert.strictEqual(requests.length, 1)
  })
  it('does not query intermediate IME text and blocks the composition Enter submission', async () => {
    await box()
    await act(async () => {
      Simulate.compositionStart(input())
    })
    await type('台灣文章')
    await wait(330)
    assert.strictEqual(requests.length, 0)
    await key('Enter', { keyCode: 229 })
    await act(async () => {
      Simulate.compositionEnd(input())
    })
    await submit()
    assert.deepStrictEqual(submitted, [])
    await wait(340)
    assert.strictEqual(requests.length, 1)
    await key('Enter')
    await submit()
    assert.deepStrictEqual(submitted, ['台灣文章'])
  })
  it('cancels a pending debounce on blur and lets Tab leave the combobox', async () => {
    await box('climate')
    await focus()
    await act(async () => {
      Simulate.blur(input())
    })
    await wait(340)
    assert.strictEqual(requests.length, 0)
    assert.strictEqual(input().getAttribute('aria-expanded'), 'false')
  })
  it('masks old options immediately and ignores late replies even if transport ignores cancellation', async () => {
    const pending = deferred()
    transport = url =>
      url.endsWith('q=climate')
        ? pending.promise
        : Promise.resolve(response(['Policy result']))
    await box('climate')
    await focus()
    await wait(340)
    await type('policy')
    assert.strictEqual(options().length, 0)
    assert(requests[0].config.cancelToken.reason)
    await wait(340)
    assert.strictEqual(options()[0].textContent, 'Policy result')
    await act(async () => {
      pending.resolve(response(['OLD result']))
    })
    assert.strictEqual(options()[0].textContent, 'Policy result')
  })
  it('does not accept a previous API origin response after an origin change', async () => {
    const pending = deferred()
    transport = url =>
      url.startsWith(ORIGIN + '/')
        ? pending.promise
        : Promise.resolve(response(['New origin']))
    await box('climate')
    await focus()
    await wait(340)
    await box('climate', 'http://other-search.test')
    assert.strictEqual(options().length, 0)
    await wait(340)
    await act(async () => {
      pending.resolve(response(['Old origin']))
    })
    assert.strictEqual(options()[0].textContent, 'New origin')
  })
  it('cancels an in-flight request when unmounted', async () => {
    const pending = deferred()
    transport = () => pending.promise
    await box('climate')
    await focus()
    await wait(340)
    await act(async () => {
      root.unmount()
    })
    root = null
    assert(requests[0].config.cancelToken.reason)
    await act(async () => {
      pending.resolve(response(['Late']))
    })
  })
  it('supports wrapped Arrow navigation, active descendant and Enter selection without double submit', async () => {
    await box('climate')
    await focus()
    await wait(340)
    let scrolled = false
    options()[1].scrollIntoView = () => {
      scrolled = true
    }
    await key('ArrowUp')
    assert(scrolled)
    assert.strictEqual(options()[1].getAttribute('aria-selected'), 'true')
    assert.strictEqual(
      input().getAttribute('aria-activedescendant'),
      options()[1].id
    )
    await key('ArrowDown')
    assert.strictEqual(options()[0].getAttribute('aria-selected'), 'true')
    await key('Enter')
    assert.deepStrictEqual(submitted, ['Climate policy'])
    assert.strictEqual(input().value, 'Climate policy')
    assert.strictEqual(options().length, 0)
    assert.strictEqual(input().getAttribute('aria-activedescendant'), null)
    assert.strictEqual(document.activeElement, input())
  })
  it('closes options with Escape without changing the draft or applied query', async () => {
    await box('climate')
    await focus()
    await wait(340)
    await key('Escape')
    assert.strictEqual(options().length, 0)
    assert.strictEqual(input().value, 'climate')
    assert.deepStrictEqual(submitted, [])
  })
  it('supports pointer selection and renders API suggestion text without HTML interpretation', async () => {
    transport = async () => response(['<img src=x onerror=alert(1)>'])
    await box('climate')
    await focus()
    await wait(340)
    assert.strictEqual(host.querySelector('img'), null)
    assert(options()[0].textContent.includes('<img'))
    await click(options()[0])
    assert.deepStrictEqual(submitted, ['<img src=x onerror=alert(1)>'])
  })
  it('keeps result cards and normal submission usable after discovery fails', async () => {
    transport = async () => {
      throw new Error('offline')
    }
    await page({ q: 'climate' })
    await focus()
    await wait(340)
    assert(host.textContent.includes('仍可直接搜尋'))
    assert.strictEqual(host.querySelectorAll('article').length, 10)
    await submit()
    assert.deepStrictEqual(loadSearchHistory('guest').queries, ['climate'])
  })
  it('labels popular mock queries as demo and applies one with existing filters/sort preserved', async () => {
    const { history } = await page({
      tags: ['environment'],
      sort: 'oldest',
      page: 2,
    })
    await focus()
    await wait(40)
    assert(host.textContent.includes('示範查詢，非實際統計'))
    await click(options()[0])
    const params = parseSearchQuery(history.location.search)
    assert.strictEqual(params.q, '台灣')
    assert.strictEqual(params.page, 1)
    assert.strictEqual(params.sort, 'oldest')
    assert.deepStrictEqual(params.tags, ['environment'])
    assert.deepStrictEqual(loadSearchHistory('guest').queries, ['台灣'])
  })
  it('does not rewrite history for direct URL visits, filters or back/forward', async () => {
    saveSearchHistory('guest', ['saved'])
    const before = window.localStorage.getItem(getSearchHistoryKey('guest'))
    const { history } = await page({ q: 'climate' })
    await act(async () => {
      history.push('/search?q=policy&tag=environment')
      history.goBack()
    })
    assert.strictEqual(
      window.localStorage.getItem(getSearchHistoryKey('guest')),
      before
    )
    assert(
      host
        .querySelector('[aria-label="近期搜尋"]')
        .textContent.includes('saved')
    )
  })
  it('records explicit searches once, deduplicates/reorders them, and ignores query clearing', async () => {
    saveSearchHistory('guest', ['first', 'Climate'])
    await page({ tags: ['environment'] })
    await type('climate')
    await submit()
    assert.deepStrictEqual(loadSearchHistory('guest').queries, [
      'climate',
      'first',
    ])
    await click(host.querySelector('[aria-label="清除搜尋字詞"]'))
    assert.deepStrictEqual(loadSearchHistory('guest').queries, [
      'climate',
      'first',
    ])
  })
  it('replaces an unsent draft when history selects the already-applied query without duplicate navigation', async () => {
    saveSearchHistory('guest', ['climate'])
    const { history } = await page({ q: 'climate' })
    const locationKey = history.location.key
    await type('unsent draft')
    await click(
      Array.from(
        host.querySelector('[aria-label="近期搜尋"]').querySelectorAll('button')
      ).find(button => button.textContent === 'climate')
    )
    assert.strictEqual(input().value, 'climate')
    assert.strictEqual(history.location.key, locationKey)
    assert.deepStrictEqual(loadSearchHistory('guest').queries, ['climate'])
  })

  it('selects a history query preserving criteria and supports individual/all deletion', async () => {
    saveSearchHistory('guest', ['first', 'climate'])
    saveSearchHistory('user:42', ['private'])
    const { history } = await page({
      tags: ['environment'],
      sort: 'oldest',
      page: 2,
    })
    const section = host.querySelector('[aria-label="近期搜尋"]')
    await click(
      Array.from(section.querySelectorAll('button')).find(
        button => button.textContent === 'first'
      )
    )
    assert.strictEqual(parseSearchQuery(history.location.search).q, 'first')
    assert.deepStrictEqual(parseSearchQuery(history.location.search).tags, [
      'environment',
    ])
    assert.strictEqual(parseSearchQuery(history.location.search).page, 1)
    await click(host.querySelector('[aria-label="刪除搜尋紀錄：first"]'))
    assert.deepStrictEqual(loadSearchHistory('guest').queries, ['climate'])
    await click(
      Array.from(host.querySelectorAll('button')).find(
        button => button.textContent === '清除搜尋紀錄'
      )
    )
    assert.deepStrictEqual(loadSearchHistory('guest').queries, [])
    assert.deepStrictEqual(loadSearchHistory('user:42').queries, ['private'])
  })
  it('falls back to in-memory history when the localStorage getter is blocked', async () => {
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      get: () => {
        throw new Error('blocked')
      },
    })
    await page()
    await type('climate')
    await submit()
    const section = host.querySelector('[aria-label="近期搜尋"]')
    assert(section.textContent.includes('本次瀏覽'))
    assert(section.textContent.includes('climate'))
    assert.strictEqual(host.querySelectorAll('article').length, 10)
  })
  it('warns if persistent deletion fails instead of claiming the history was erased', async () => {
    const storage = window.localStorage
    saveSearchHistory('guest', ['private'])
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      value: {
        getItem: keyName => storage.getItem(keyName),
        setItem: (keyName, value) => storage.setItem(keyName, value),
        removeItem: () => {
          throw new Error('blocked')
        },
      },
    })
    await page()
    await click(
      Array.from(host.querySelectorAll('button')).find(
        button => button.textContent === '清除搜尋紀錄'
      )
    )
    assert(
      host.querySelector('[role="alert"]').textContent.includes('無法刪除')
    )
    assert(storage.getItem(getSearchHistoryKey('guest')))
    Object.defineProperty(window, 'localStorage', storageDescriptor)
    await click(
      Array.from(host.querySelectorAll('button')).find(
        button => button.textContent === '清除搜尋紀錄'
      )
    )
    assert.strictEqual(storage.getItem(getSearchHistoryKey('guest')), null)
    assert(!host.querySelector('[aria-label="近期搜尋"]'))
  })
  it('refreshes visible history after another tab changes or clears storage', async () => {
    await page()
    saveSearchHistory('guest', ['from another tab'])
    await act(async () => {
      window.dispatchEvent(
        new window.StorageEvent('storage', {
          key: getSearchHistoryKey('guest'),
        })
      )
    })
    assert(
      host
        .querySelector('[aria-label="近期搜尋"]')
        .textContent.includes('from another tab')
    )
    window.localStorage.clear()
    await act(async () => {
      window.dispatchEvent(new window.StorageEvent('storage', { key: null }))
    })
    assert(!host.querySelector('[aria-label="近期搜尋"]'))
  })
  it('uses Redux updates as the visible history source', async () => {
    const { store } = await page()
    await act(async () =>
      store.actions.recordSearchHistory('guest', 'redux sentinel')
    )
    assert.deepStrictEqual(store.getState().searchHistory.queries, [
      'redux sentinel',
    ])
    assert(
      host
        .querySelector('[aria-label="近期搜尋"]')
        .textContent.includes('redux sentinel')
    )
    await act(async () => store.actions.clearSearchHistory('guest'))
    assert(!host.querySelector('[aria-label="近期搜尋"]'))
  })
  it('shares a single Redux history between multiple mounted hook consumers', async () => {
    const { store } = await page()
    function Probe() {
      const recent = useSearchHistory('guest')
      return <output>{recent.queries.join(',')}</output>
    }
    await act(async () =>
      root.render(
        <Provider store={store}>
          <Probe />
          <Probe />
        </Provider>
      )
    )
    await act(async () => store.actions.recordSearchHistory('guest', 'shared'))
    assert.deepStrictEqual(
      Array.from(host.querySelectorAll('output')).map(node => node.textContent),
      ['shared', 'shared']
    )
  })
  it('retains store-local memory after unmount/remount when storage is blocked', async () => {
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      get: () => {
        throw new Error('blocked')
      },
    })
    const { store, history } = await page()
    await type('climate')
    await submit()
    await act(async () => root.render(null))
    await act(async () =>
      root.render(
        <Router history={history}>
          <Provider store={store}>
            <HelmetProvider>
              <Search />
            </HelmetProvider>
          </Provider>
        </Router>
      )
    )
    assert.deepStrictEqual(store.getState().searchHistory.queries, ['climate'])
    assert(
      host
        .querySelector('[aria-label="近期搜尋"]')
        .textContent.includes('climate')
    )
  })
  it('refreshes available history changed by another tab while Search was unmounted', async () => {
    saveSearchHistory('guest', ['before'])
    const { store, history } = await page()
    await act(async () => root.render(null))
    saveSearchHistory('guest', ['changed while away'])
    await act(async () =>
      root.render(
        <Router history={history}>
          <Provider store={store}>
            <HelmetProvider>
              <Search />
            </HelmetProvider>
          </Provider>
        </Router>
      )
    )
    assert.deepStrictEqual(store.getState().searchHistory.queries, [
      'changed while away',
    ])
    assert(
      host
        .querySelector('[aria-label="近期搜尋"]')
        .textContent.includes('changed while away')
    )
  })
  it('ignores another scope and sessionStorage events', async () => {
    const { store } = await page()
    await act(async () => store.actions.recordSearchHistory('guest', 'current'))
    saveSearchHistory('guest', ['must not refresh'])
    await act(async () => {
      window.dispatchEvent(
        new window.StorageEvent('storage', {
          key: getSearchHistoryKey('user:42'),
        })
      )
      window.dispatchEvent(
        new window.StorageEvent('storage', {
          key: getSearchHistoryKey('guest'),
          storageArea: window.sessionStorage,
        })
      )
    })
    assert.deepStrictEqual(store.getState().searchHistory.queries, ['current'])
    assert(!host.textContent.includes('must not refresh'))
  })
  it('hides pending account history without showing guest data or recording during auth', async () => {
    saveSearchHistory('user:42', ['private account query'])
    saveSearchHistory('guest', ['guest query'])
    const { store } = await page(
      {},
      { isAuthed: true, userInfo: { user_id: 42 } }
    )
    await act(async () =>
      store.dispatch({ type: twreporterRedux.actionTypes.REQUEST_AUTH })
    )
    assert(!host.querySelector('[aria-label="近期搜尋"]'))
    assert.deepStrictEqual(store.getState().searchHistory.queries, [])
    await type('climate')
    await submit()
    assert.deepStrictEqual(loadSearchHistory('guest').queries, ['guest query'])
    assert.deepStrictEqual(loadSearchHistory('user:42').queries, [
      'private account query',
    ])
  })
  it('rejects a stale hook callback retained after logout', async () => {
    const { store } = await page(
      {},
      { isAuthed: true, userInfo: { user_id: 42 } }
    )
    let staleRecord
    function Probe() {
      staleRecord = useSearchHistory('user:42').record
      return null
    }
    await act(async () =>
      root.render(
        <Provider store={store}>
          <Probe />
        </Provider>
      )
    )
    const record = staleRecord
    await act(async () => root.render(null))
    await act(async () =>
      store.dispatch({ type: twreporterRedux.actionTypes.AUTH_CLEAR })
    )
    await act(async () => record('stale private query'))
    assert.deepStrictEqual(store.getState().searchHistory.queries, [])
    assert.deepStrictEqual(loadSearchHistory('user:42').queries, [])
    assert.deepStrictEqual(loadSearchHistory('guest').queries, [])
  })
  it('clears account data on logout and reveals only the separate guest history', async () => {
    saveSearchHistory('user:42', ['private account query'])
    saveSearchHistory('guest', ['guest query'])
    const { store } = await page(
      {},
      { isAuthed: true, userInfo: { user_id: 42 } }
    )
    assert(
      host
        .querySelector('[aria-label="近期搜尋"]')
        .textContent.includes('private account query')
    )
    await act(async () => {
      store.dispatch({ type: twreporterRedux.actionTypes.AUTH_CLEAR })
    })
    const section = host.querySelector('[aria-label="近期搜尋"]')
    assert(!section.textContent.includes('private account query'))
    assert(section.textContent.includes('guest query'))
    assert.deepStrictEqual(loadSearchHistory('user:42').queries, [])
  })
})
