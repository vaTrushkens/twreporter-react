/* global describe, it, beforeEach, afterEach, after */
import assert from 'assert'
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { Simulate } from 'react-dom/test-utils'
import { Provider } from 'react-redux'
import { Router } from 'react-router-dom'
import { createMemoryHistory } from 'history'
import { HelmetProvider } from 'react-helmet-async'
import Search from '../../containers/Search'
import SearchBox from './SearchBox'
import SearchResultCard from './SearchResultCard'
import createStore from '../../redux/create-store'
import { createSearchRuntime, fetchSearch } from '../../redux/search'
import {
  createLocalSearchIndex,
  searchLocalIndex,
} from '../../utils/local-search'
import {
  parseSearchQuery,
  serializeSearchQuery,
} from '../../utils/search-query'
import restoreSearchTestDom from '../../test/setup-search-dom'

const NOW = Date.parse('2026-12-02T04:00:00Z')
const index = createLocalSearchIndex(
  Array.from({ length: 23 }, (_, i) => ({
    id: String(i),
    slug: `climate-${i}`,
    state: 'published',
    style: 'article',
    title: `Climate article ${i}`,
    published_date: '2026-01-01T00:00:00Z',
    content: { html: '<p>Policy body text</p>' },
    tags: [{ id: 'environment', name: 'Environment' }],
    writers: [],
    hero_image: { url: 'https://example.test/image.jpg' },
  }))
)
const result = params => searchLocalIndex(index, params, { now: NOW })
const deferred = () => {
  let complete
  const promise = new Promise(resolve => {
    complete = resolve
  })
  return { promise, resolve: complete }
}

// Run this suite in its own Mocha process with setup-search-dom loaded first.
// ReactDOM and Helmet determine browser availability when they are imported.
describe('Native search DOM interactions', () => {
  let host, root
  beforeEach(() => {
    host = document.createElement('div')
    document.body.appendChild(host)
    root = createRoot(host)
  })
  afterEach(async () => {
    await act(async () => {
      root.unmount()
    })
    host.remove()
  })
  after(() => restoreSearchTestDom())

  async function mount(
    params = {},
    handler = async applied => result(applied)
  ) {
    let calls = 0
    const runtime = createSearchRuntime({
      now: () => NOW,
      createApi: () => ({
        search: applied => {
          calls++
          return handler(applied)
        },
      }),
    })
    const store = createStore(
      { origins: { api: 'http://search.test' } },
      '',
      false,
      { searchRuntime: runtime }
    )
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
    return { store, history, calls: () => calls }
  }
  const input = () => host.querySelector('input[name="q"]')
  async function type(value) {
    await act(async () => {
      Simulate.change(input(), { target: { value } })
    })
  }
  async function submit() {
    await act(async () => {
      host
        .querySelector('form')
        .dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }))
    })
  }
  async function click(element) {
    await act(async () => {
      element.dispatchEvent(
        new window.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 })
      )
    })
  }

  it('uses prefetched cache without a second API request on mount', async () => {
    const page = await mount({ q: 'climate' })
    assert.strictEqual(page.calls(), 1)
    assert.strictEqual(host.querySelectorAll('article').length, 10)
    assert.strictEqual(input().value, 'climate')
  })

  it('keeps draft local, then submits encoded text preserving filters and resetting the page', async () => {
    const { history, calls } = await mount({
      q: 'climate',
      tags: ['environment'],
      sort: 'oldest',
      page: 2,
    })
    await type('台灣 & climate')
    assert.strictEqual(calls(), 1)
    assert.strictEqual(parseSearchQuery(history.location.search).page, 2)
    await submit()
    const params = parseSearchQuery(history.location.search)
    assert.strictEqual(params.q, '台灣 & climate')
    assert.strictEqual(params.page, 1)
    assert.strictEqual(params.sort, 'oldest')
    assert.deepStrictEqual(params.tags, ['environment'])
    assert.strictEqual(history.action, 'PUSH')
  })

  it('clears the applied query, resets page and returns focus to the input', async () => {
    const { history } = await mount({ q: 'climate', page: 2 })
    await click(host.querySelector('[aria-label="清除搜尋字詞"]'))
    assert.strictEqual(input().value, '')
    assert.strictEqual(document.activeElement, input())
    assert.strictEqual(parseSearchQuery(history.location.search).q, '')
    assert.strictEqual(parseSearchQuery(history.location.search).page, 1)
  })

  it('changes sort in the URL without losing query or filters', async () => {
    const { history } = await mount({
      q: 'climate',
      tags: ['environment'],
      page: 2,
    })
    await act(async () => {
      Simulate.change(host.querySelector('select'), {
        target: { value: 'oldest' },
      })
    })
    const params = parseSearchQuery(history.location.search)
    assert.strictEqual(params.sort, 'oldest')
    assert.strictEqual(params.page, 1)
    assert.strictEqual(params.q, 'climate')
    assert.deepStrictEqual(params.tags, ['environment'])
  })

  it('supports pagination and back/forward including input synchronization and cache reuse', async () => {
    const { history, calls } = await mount({ q: 'climate' })
    await click(host.querySelector('[rel="next"]'))
    assert.strictEqual(parseSearchQuery(history.location.search).page, 2)
    await type('missing')
    await submit()
    assert(host.textContent.includes('找不到符合條件的文章'))
    await act(async () => {
      history.goBack()
    })
    assert.strictEqual(input().value, 'climate')
    assert.strictEqual(parseSearchQuery(history.location.search).page, 2)
    assert.strictEqual(host.querySelectorAll('article').length, 10)
    assert.strictEqual(calls(), 3)
    await act(async () => {
      history.goForward()
    })
    assert.strictEqual(input().value, 'missing')
    assert.strictEqual(calls(), 3)
  })

  it('does not show another query cards while a new URL is loading', async () => {
    const pending = deferred()
    const { history } = await mount({ q: 'climate' }, params =>
      params.q === 'missing' ? pending.promise : Promise.resolve(result(params))
    )
    await act(async () => {
      history.push('/search?q=missing')
    })
    assert.strictEqual(host.querySelectorAll('article').length, 0)
    assert.strictEqual(
      host.querySelector('[aria-label="搜尋結果"]').getAttribute('aria-busy'),
      'true'
    )
    await act(async () => {
      pending.resolve(result({ q: 'missing' }))
    })
    assert(host.textContent.includes('找不到符合條件的文章'))
  })

  it('shows a retryable failure and requests again when retry is clicked', async () => {
    let fail = false
    const { history, calls } = await mount({ q: 'climate' }, params =>
      fail
        ? Promise.reject(new Error('offline'))
        : Promise.resolve(result(params))
    )
    fail = true
    await act(async () => {
      history.push('/search?q=policy')
    })
    assert(host.querySelector('[role="alert"]'))
    assert.strictEqual(host.querySelectorAll('article').length, 0)
    fail = false
    await click(
      Array.from(host.querySelectorAll('button')).find(
        button => button.textContent === '重新載入'
      )
    )
    assert.strictEqual(calls(), 3)
    assert(!host.querySelector('[role="alert"]'))
    assert.strictEqual(host.querySelectorAll('article').length, 10)
  })

  it('labels retained stale cards when refreshing their query fails', async () => {
    let fail = false
    const { store } = await mount({ q: 'climate' }, params =>
      fail
        ? Promise.reject(new Error('offline'))
        : Promise.resolve(result(params))
    )
    fail = true
    await act(async () => {
      await store
        .dispatch(fetchSearch({ q: 'climate' }, { force: true }))
        .catch(() => {})
    })
    assert(
      host
        .querySelector('[role="alert"]')
        .textContent.includes('以下為先前載入的結果')
    )
    assert.strictEqual(host.querySelectorAll('article').length, 10)
  })

  it('does not submit intermediate Chinese IME composition text', async () => {
    const submitted = []
    await act(async () => {
      root.render(<SearchBox value="" onSearch={q => submitted.push(q)} />)
    })
    await act(async () => {
      Simulate.compositionStart(input())
    })
    await type('台')
    await submit()
    assert.deepStrictEqual(submitted, [])
    await act(async () => {
      Simulate.compositionEnd(input())
    })
    await type('台灣')
    await submit()
    assert.deepStrictEqual(submitted, ['台灣'])
  })

  it('synchronizes the draft when the applied prop changes', async () => {
    await act(async () => {
      root.render(<SearchBox value="first" onSearch={() => {}} />)
    })
    await type('unsent')
    await act(async () => {
      root.render(<SearchBox value="second" onSearch={() => {}} />)
    })
    assert.strictEqual(input().value, 'second')
  })

  it('replaces a failed image with the local fallback', async () => {
    const history = createMemoryHistory()
    await act(async () => {
      root.render(
        <Router history={history}>
          <SearchResultCard result={result({}).records[0]} />
        </Router>
      )
    })
    const image = host.querySelector('img')
    await act(async () => {
      Simulate.error(image)
    })
    assert.strictEqual(image.getAttribute('src'), '/asset/logo.png')
    await act(async () => {
      Simulate.error(image)
    })
    assert.strictEqual(image.getAttribute('src'), '/asset/logo.png')
  })
})
