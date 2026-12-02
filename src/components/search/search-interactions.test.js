/* global describe, it, beforeEach, afterEach, after */
import assert from 'assert'
import nock from 'nock'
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
import FacetFilter from './FacetFilter'
import SearchHistory from './SearchHistory'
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
    title: `Climate article ${i}`,
    published_date: '2026-01-01T00:00:00Z',
    content: { html: '<p>Policy body text</p>' },
    categories: [
      {
        id: i % 2 ? 'social' : 'politics',
        name: i % 2 ? 'Social' : 'Politics',
      },
    ],
    tags: [
      { id: 'environment', name: 'Environment' },
      ...(i % 2 ? [{ id: 'health', name: 'Health' }] : []),
    ],
    writers: [{ id: i % 2 ? 'b' : 'a', name: i % 2 ? 'Writer B' : 'Writer A' }],
    style: i < 3 ? 'article:v2:photo' : 'article',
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
  const originalMatchMedia = window.matchMedia
  let resize
  let desktop
  beforeEach(() => {
    desktop = false
    resize = null
    window.matchMedia = query => ({
      get matches() {
        return desktop
      },
      media: query,
      addEventListener: (event, listener) => {
        resize = listener
      },
      removeEventListener: () => {},
    })
    nock.disableNetConnect()
    window.localStorage.clear()
    host = document.createElement('div')
    document.body.appendChild(host)
    root = createRoot(host)
  })
  afterEach(async () => {
    await act(async () => {
      root.unmount()
    })
    host.remove()
    window.matchMedia = originalMatchMedia
    nock.cleanAll()
    nock.enableNetConnect()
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
        .dispatchEvent(
          new window.Event('submit', { bubbles: true, cancelable: true })
        )
    })
  }
  async function click(element) {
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

  it('collapses mobile filters and preserves manual opening through query updates', async () => {
    await mount({ q: 'climate' })
    const panel = host.querySelector('aside details')
    assert.strictEqual(panel.open, false)
    panel.open = true
    await type('policy')
    await submit()
    assert.strictEqual(panel.open, true)
  })

  it('opens desktop filters and moves focus before collapsing on resize', async () => {
    desktop = true
    await mount({ q: 'climate' })
    const panel = host.querySelector('aside details')
    assert.strictEqual(panel.open, true)
    panel.querySelector('input').focus()
    desktop = false
    await act(async () => resize())
    assert.strictEqual(panel.open, false)
    assert.strictEqual(document.activeElement, panel.querySelector('summary'))
  })

  it('keeps the SSR disclosure usable when matchMedia is unavailable', async () => {
    window.matchMedia = undefined
    await mount()
    assert.strictEqual(host.querySelector('aside details').open, true)
  })

  it('collapses mobile history, preserves toggles and exposes deletion errors', async () => {
    const props = {
      queries: ['climate'],
      available: true,
      onSelect: () => {},
      onRemove: () => {},
      onClear: () => {},
    }
    await act(async () => root.render(<SearchHistory {...props} />))
    const panel = host.querySelector('details')
    assert.strictEqual(panel.open, false)
    panel.open = true
    await act(async () =>
      root.render(<SearchHistory {...props} queries={['policy']} />)
    )
    assert.strictEqual(panel.open, true)
    panel.open = false
    await act(async () =>
      root.render(<SearchHistory {...props} error="Deletion failed" />)
    )
    assert.strictEqual(panel.open, true)
    assert.strictEqual(
      host.querySelector('[role="alert"]').textContent,
      'Deletion failed'
    )
  })

  it('focuses completed pagination results including cached pages', async () => {
    await mount({ q: 'climate' })
    const next = host.querySelector('[rel="next"]')
    next.focus()
    await click(next)
    const region = host.querySelector('[aria-label="搜尋結果"]')
    assert.strictEqual(document.activeElement, region)
    await click(host.querySelector('[rel="prev"]'))
    assert.strictEqual(document.activeElement, region)
  })

  it('waits for pagination and does not steal focus from a newly focused input', async () => {
    const pending = deferred()
    await mount({ q: 'climate' }, params =>
      params.page === 2 ? pending.promise : Promise.resolve(result(params))
    )
    const next = host.querySelector('[rel="next"]')
    next.focus()
    await click(next)
    assert.notStrictEqual(
      document.activeElement,
      host.querySelector('[aria-label="搜尋結果"]')
    )
    await act(async () => input().focus())
    await act(async () => pending.resolve(result({ q: 'climate', page: 2 })))
    assert.strictEqual(document.activeElement, input())
  })

  it('focuses the error region after failed pagination', async () => {
    await mount({ q: 'climate' }, params =>
      params.page === 2
        ? Promise.reject(new Error('offline'))
        : Promise.resolve(result(params))
    )
    await click(host.querySelector('[rel="next"]'))
    assert(host.querySelector('[role="alert"]'))
    assert.strictEqual(
      document.activeElement,
      host.querySelector('[aria-label="搜尋結果"]')
    )
  })

  it('does not move focus for draft, filter updates or browser history navigation', async () => {
    const { history } = await mount({ q: 'climate' })
    await act(async () => input().focus())
    await type('policy')
    assert.strictEqual(document.activeElement, input())
    const sort = host.querySelector('select[name="sort"]')
    await act(async () => sort.focus())
    await act(async () =>
      Simulate.change(sort, { target: { value: 'oldest' } })
    )
    assert.strictEqual(document.activeElement, sort)
    await act(async () => history.goBack())
    assert.strictEqual(document.activeElement, sort)
  })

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
      Simulate.change(host.querySelector('select[name="sort"]'), {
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

  const checkbox = (field, id) =>
    host.querySelector(`input[name="${field}"][value="${id}"]`)
  const change = async (element, value) => {
    await act(async () => {
      Simulate.change(element, { target: { value } })
    })
  }
  const applyDates = async () => {
    await act(async () => {
      host
        .querySelector('form[aria-label="日期篩選"]')
        .dispatchEvent(
          new window.Event('submit', { bubbles: true, cancelable: true })
        )
    })
  }

  it('combines category values with OR and different groups with AND, resetting page', async () => {
    const { history } = await mount({ q: 'climate', sort: 'oldest', page: 2 })
    await click(checkbox('categories', 'politics'))
    assert.deepStrictEqual(
      parseSearchQuery(history.location.search).categories,
      ['politics']
    )
    assert.strictEqual(parseSearchQuery(history.location.search).page, 1)
    assert.strictEqual(parseSearchQuery(history.location.search).sort, 'oldest')
    assert(host.textContent.includes('找到 12 篇文章'))
    await click(checkbox('categories', 'social'))
    assert(host.textContent.includes('找到 23 篇文章'))
    await click(checkbox('authors', 'a'))
    assert(host.textContent.includes('找到 12 篇文章'))
    assert.deepStrictEqual(parseSearchQuery(history.location.search).authors, [
      'a',
    ])
  })

  it('shows API facet counts before pagination and excludes the group own filter', async () => {
    await mount({ categories: ['politics'] })
    assert.strictEqual(host.querySelectorAll('article').length, 10)
    assert(
      checkbox('categories', 'social').parentElement.textContent.includes('11')
    )
    assert(
      checkbox('categories', 'politics').parentElement.textContent.includes(
        '12'
      )
    )
    await act(async () =>
      host.querySelector('[aria-label="搜尋標籤選項"]').focus()
    )
    assert(
      Array.from(
        host.querySelectorAll('[aria-label="標籤建議"] [role="option"]')
      )
        .find(option => option.textContent.startsWith('Environment'))
        .textContent.includes('12')
    )
  })

  it('supports OR tag choices from facets and local author lookup without discovery requests', async () => {
    const { history, calls } = await mount({ tags: ['health'] })
    await act(async () =>
      host.querySelector('[aria-label="搜尋標籤選項"]').focus()
    )
    assert.strictEqual(calls(), 1)
    assert(host.querySelector('[aria-label="已選標籤"]'))
    await click(
      Array.from(
        host.querySelectorAll('[aria-label="標籤建議"] [role="option"]')
      ).find(option => option.textContent.startsWith('Environment'))
    )
    assert.deepStrictEqual(parseSearchQuery(history.location.search).tags, [
      'environment',
      'health',
    ])
    assert(host.textContent.includes('找到 23 篇文章'))
    const beforeLookup = calls()
    await change(host.querySelector('[aria-label="搜尋作者選項"]'), 'Writer B')
    assert(!checkbox('authors', 'a'))
    assert(checkbox('authors', 'b'))
    assert.strictEqual(calls(), beforeLookup)
    await click(checkbox('authors', 'b'))
    assert(host.textContent.includes('找到 11 篇文章'))
  })

  it('selects content types without interpreting interactive articles as infographics', async () => {
    const { history } = await mount()
    assert(checkbox('types', 'infographic').disabled)
    await click(checkbox('types', 'photo'))
    assert.deepStrictEqual(parseSearchQuery(history.location.search).types, [
      'photo',
    ])
    assert.strictEqual(host.querySelectorAll('article').length, 3)
    await click(checkbox('types', 'article'))
    assert(host.textContent.includes('找到 23 篇文章'))
  })

  it('removes a selected unknown zero-count value and recovers results', async () => {
    const { history } = await mount({
      q: 'climate',
      authors: ['missing-author'],
    })
    const selected = checkbox('authors', 'missing-author')
    assert(selected.checked)
    assert(!selected.disabled)
    await click(host.querySelector('[aria-label="移除作者：missing-author"]'))
    assert.deepStrictEqual(
      parseSearchQuery(history.location.search).authors,
      []
    )
    assert.strictEqual(host.querySelectorAll('article').length, 10)
  })

  it('clears all filters but keeps query and sort', async () => {
    const { history } = await mount({
      q: 'climate',
      categories: ['politics'],
      authors: ['a'],
      tags: ['environment'],
      types: ['article'],
      from: '2026-01-01',
      sort: 'oldest',
      page: 2,
    })
    await click(
      Array.from(host.querySelectorAll('button')).find(
        button => button.textContent === '清除全部篩選'
      )
    )
    const params = parseSearchQuery(history.location.search)
    assert.strictEqual(params.q, 'climate')
    assert.strictEqual(params.sort, 'oldest')
    assert.strictEqual(params.page, 1)
    for (const field of ['categories', 'authors', 'tags', 'types'])
      assert.deepStrictEqual(params[field], [])
    assert.strictEqual(params.from, '')
    assert(!host.querySelector('[aria-label="已套用篩選"]'))
  })

  it('applies relative dates immediately and replaces them with a submitted custom range', async () => {
    const { history } = await mount({ q: 'climate', page: 2 })
    await change(host.querySelector('select[name="datePreset"]'), 'week')
    assert.strictEqual(
      parseSearchQuery(history.location.search).datePreset,
      'week'
    )
    assert.strictEqual(parseSearchQuery(history.location.search).page, 1)
    assert(host.textContent.includes('找到 0 篇文章'))
    await change(host.querySelector('input[name="from"]'), '2026-01-01')
    await change(host.querySelector('input[name="to"]'), '2026-01-01')
    assert.strictEqual(
      parseSearchQuery(history.location.search).datePreset,
      'week'
    )
    await applyDates()
    const params = parseSearchQuery(history.location.search)
    assert.strictEqual(params.datePreset, '')
    assert.strictEqual(params.from, '2026-01-01')
    assert.strictEqual(params.to, '2026-01-01')
    assert(host.textContent.includes('找到 23 篇文章'))
  })

  it('rejects reversed and impossible date drafts without changing applied URL', async () => {
    const { history, calls } = await mount({ from: '2026-01-01' })
    const before = history.location.search
    await change(host.querySelector('input[name="from"]'), '2026-02-01')
    await change(host.querySelector('input[name="to"]'), '2026-01-01')
    await applyDates()
    assert(host.querySelector('form [role="alert"]'))
    assert.strictEqual(history.location.search, before)
    await change(host.querySelector('input[name="from"]'), '2026-02-30')
    await applyDates()
    assert(host.querySelector('form [role="alert"]'))
    assert.strictEqual(history.location.search, before)
    assert.strictEqual(calls(), 1)
  })

  it('supports open-ended dates and removing the date chip', async () => {
    const { history } = await mount()
    await change(host.querySelector('input[name="to"]'), '2026-01-01')
    await applyDates()
    assert.strictEqual(
      parseSearchQuery(history.location.search).to,
      '2026-01-01'
    )
    assert(host.textContent.includes('找到 23 篇文章'))
    await click(
      host.querySelector('[aria-label="移除日期：不限 至 2026-01-01"]')
    )
    assert.strictEqual(parseSearchQuery(history.location.search).to, '')
    assert.strictEqual(host.querySelector('input[name="to"]').value, '')
  })

  it('restores checkbox and date drafts on back/forward', async () => {
    const { history } = await mount({
      categories: ['politics'],
      from: '2026-01-01',
    })
    await change(host.querySelector('input[name="from"]'), '2026-06-01')
    await change(host.querySelector('select[name="datePreset"]'), 'year')
    await click(checkbox('categories', 'politics'))
    await act(async () => {
      history.goBack()
      history.goBack()
    })
    assert(checkbox('categories', 'politics').checked)
    assert.strictEqual(
      host.querySelector('input[name="from"]').value,
      '2026-01-01'
    )
    await act(async () => {
      history.goForward()
    })
    assert.strictEqual(
      host.querySelector('select[name="datePreset"]').value,
      'year'
    )
    assert.strictEqual(host.querySelector('input[name="from"]').value, '')
  })

  it('lets selected filters be removed while another query is loading', async () => {
    const pending = deferred()
    const { history } = await mount({ tags: ['environment'] }, params =>
      params.q === 'pending' ? pending.promise : Promise.resolve(result(params))
    )
    await act(async () => {
      history.push('/search?q=pending&tag=environment')
    })
    const chip = host.querySelector('[aria-label="已選標籤"]')
    assert(chip)
    assert(!chip.querySelector('button').disabled)
    assert(!chip.querySelector('small'))
    await click(chip.querySelector('button'))
    assert.deepStrictEqual(parseSearchQuery(history.location.search).tags, [])
    await act(async () => {
      pending.resolve(result({ q: 'pending' }))
    })
  })

  it('enforces the selection limit without disabling removal', async () => {
    let changed
    const values = Array.from({ length: 21 }, (_, i) => ({
      id: `id-${i}`,
      name: `Tag ${i}`,
      count: 1,
    }))
    const selected = values.slice(0, 20).map(value => value.id)
    await act(async () => {
      root.render(
        <FacetFilter
          field="tags"
          facets={{ tags: values }}
          selected={selected}
          onChange={next => {
            changed = next
          }}
          searchable
        />
      )
    })
    assert(checkbox('tags', 'id-20').disabled)
    assert(!checkbox('tags', 'id-0').disabled)
    await click(checkbox('tags', 'id-0'))
    assert.strictEqual(changed.length, 19)
    await change(host.querySelector('[aria-label="搜尋標籤選項"]'), 'no match')
    assert(checkbox('tags', 'id-1'))
    assert(!checkbox('tags', 'id-20'))
  })

  it('keeps results while the native filter disclosure is collapsed', async () => {
    desktop = true
    await mount()
    const panel = host.querySelector('details')
    await click(panel.querySelector('summary'))
    assert.strictEqual(panel.open, false)
    assert.strictEqual(host.querySelectorAll('article').length, 10)
    await click(panel.querySelector('summary'))
    assert.strictEqual(panel.open, true)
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
