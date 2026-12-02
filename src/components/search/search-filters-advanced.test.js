/* global describe, it, beforeEach, afterEach, after */
import assert from 'assert'
import React, { act, useState } from 'react'
import PropTypes from 'prop-types'
import { createRoot } from 'react-dom/client'
import { Simulate } from 'react-dom/test-utils'
import axios from 'axios'
import { Provider } from 'react-redux'
import { Router } from 'react-router-dom'
import { createMemoryHistory } from 'history'
import { HelmetProvider } from 'react-helmet-async'
import FilterTags from './FilterTags'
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
import { loadSearchHistory } from '../../utils/search-history'
import restoreSearchTestDom from '../../test/setup-search-dom'

const ORIGIN = 'http://search.test'
const tag = (id, count = 999, name = id) => ({ id, name, count })
const envelope = records => ({
  data: {
    status: 'success',
    data: { records, meta: { total: records.length } },
  },
})
const deferred = () => {
  let complete
  const promise = new Promise(resolve => {
    complete = resolve
  })
  return { promise, resolve: complete }
}

// Own process: this file closes jsdom just like the other DOM suites.
describe('Tag autocomplete DOM interactions', () => {
  let host, root, originalGet, requests, transport, changes
  beforeEach(() => {
    window.localStorage.clear()
    host = document.createElement('div')
    document.body.appendChild(host)
    root = createRoot(host)
    originalGet = axios.get
    requests = []
    changes = []
    transport = async () =>
      envelope([tag('health', 999, 'Health'), tag('housing', 888, 'Housing')])
    axios.get = (url, config) => {
      requests.push({ url, config })
      return transport(url, config)
    }
  })
  afterEach(async () => {
    if (root) await act(async () => root.unmount())
    host.remove()
    axios.get = originalGet
  })
  after(() => restoreSearchTestDom())

  const panel = () => host.querySelector('[aria-label="標籤篩選"]')
  const input = () => panel().querySelector('input')
  const options = () => Array.from(panel().querySelectorAll('[role="option"]'))
  const wait = async (ms = 340) =>
    act(async () => {
      await new Promise(resolve => setTimeout(resolve, ms))
    })
  const focus = async () => act(async () => input().focus())
  const type = async value =>
    act(async () => Simulate.change(input(), { target: { value } }))
  const key = async (value, extra = {}) =>
    act(async () => Simulate.keyDown(input(), { key: value, ...extra }))
  const click = async element =>
    act(async () =>
      element.dispatchEvent(
        new window.MouseEvent('click', {
          bubbles: true,
          cancelable: true,
          button: 0,
        })
      )
    )
  function Controlled(props) {
    const [selected, setSelected] = useState(props.selected || [])
    return (
      <FilterTags
        {...props}
        selected={selected}
        onChange={next => {
          changes.push(next)
          setSelected(next)
        }}
      />
    )
  }
  Controlled.propTypes = { selected: PropTypes.arrayOf(PropTypes.string) }
  const draw = async (props = {}) =>
    act(async () => root.render(<Controlled apiOrigin={ORIGIN} {...props} />))

  it('does not request or expose a list merely on mount', async () => {
    await draw({ facets: { tags: [tag('health', 3, 'Health')] } })
    await wait()
    assert.strictEqual(requests.length, 0)
    assert.strictEqual(panel().querySelector('[role="listbox"]'), null)
    assert.strictEqual(input().getAttribute('aria-expanded'), 'false')
  })
  it('uses current facets for an empty focused draft without HTTP', async () => {
    await draw({
      facets: {
        tags: [tag('health', 3, 'Health'), tag('housing', 0), tag('chosen', 1)],
      },
      selected: ['chosen'],
    })
    await focus()
    await wait()
    assert.strictEqual(requests.length, 0)
    assert.deepStrictEqual(options().map(node => node.textContent), [
      'Health（3）',
    ])
    await click(options()[0])
    assert.deepStrictEqual(changes[0], ['chosen', 'health'])
  })
  it('debounces 300ms and accepts a single Unicode character', async () => {
    await draw()
    await type('台')
    await wait(100)
    assert.strictEqual(requests.length, 0)
    await wait()
    assert.strictEqual(requests.length, 1)
    assert(requests[0].url.endsWith('/tags?q=%E5%8F%B0'))
    assert.strictEqual(options().length, 2)
  })
  it('requests only the latest draft and never applies it automatically', async () => {
    await draw()
    await type('hea')
    await wait(70)
    await type('health')
    await wait()
    assert.strictEqual(requests.length, 1)
    assert(requests[0].url.endsWith('/tags?q=health'))
    assert.deepStrictEqual(changes, [])
  })
  it('cancels pending debounce on blur', async () => {
    await draw()
    await focus()
    await type('health')
    await act(async () => input().blur())
    await wait()
    assert.strictEqual(requests.length, 0)
  })
  it('cancels transport on blur and ignores a late response', async () => {
    const pending = deferred()
    transport = () => pending.promise
    await draw()
    await focus()
    await type('health')
    await wait()
    await act(async () => input().blur())
    assert(requests[0].config.cancelToken.reason)
    await act(async () => pending.resolve(envelope([tag('old')])))
    assert.strictEqual(options().length, 0)
    assert.strictEqual(input().getAttribute('aria-activedescendant'), null)
  })
  it('masks previous options immediately and ignores old replies after text changes', async () => {
    const old = deferred()
    transport = url =>
      url.endsWith('old')
        ? old.promise
        : Promise.resolve(envelope([tag('new')]))
    await draw()
    await type('old')
    await wait()
    await type('new')
    assert(requests[0].config.cancelToken.reason)
    assert.strictEqual(options().length, 0)
    await wait()
    assert.strictEqual(options()[0].textContent, 'new')
    await act(async () => old.resolve(envelope([tag('stale')])))
    assert.strictEqual(options()[0].textContent, 'new')
  })
  it('cancels and masks origin changes even when old transport resolves later', async () => {
    const old = deferred()
    transport = url =>
      url.startsWith(ORIGIN)
        ? old.promise
        : Promise.resolve(envelope([tag('other')]))
    await draw()
    await type('health')
    await wait()
    await draw({ apiOrigin: 'http://other.test' })
    assert(requests[0].config.cancelToken.reason)
    assert.strictEqual(options().length, 0)
    await wait()
    await act(async () => old.resolve(envelope([tag('stale')])))
    assert.strictEqual(options()[0].textContent, 'other')
  })
  it('cancels a pending timer on unmount', async () => {
    await draw()
    await type('health')
    await act(async () => root.unmount())
    root = null
    await wait()
    assert.strictEqual(requests.length, 0)
  })
  it('cancels in-flight transport on unmount', async () => {
    const pending = deferred()
    transport = () => pending.promise
    await draw()
    await type('health')
    await wait()
    await act(async () => root.unmount())
    root = null
    assert(requests[0].config.cancelToken.reason)
    await act(async () => pending.resolve(envelope([tag('late')])))
  })
  it('blocks intermediate IME requests and selection', async () => {
    await draw({ facets: { tags: [tag('health', 3)] } })
    await focus()
    await act(async () => Simulate.compositionStart(input()))
    await type('健')
    await key('Enter', { keyCode: 229 })
    await wait()
    assert.strictEqual(requests.length, 0)
    assert.deepStrictEqual(changes, [])
    await act(async () => Simulate.compositionEnd(input()))
    await wait()
    assert.strictEqual(requests.length, 1)
  })
  it('supports wrapped keyboard selection, valid ARIA and scrolling', async () => {
    await draw()
    await type('health')
    await wait()
    let scrolled = false
    options()[1].scrollIntoView = settings => {
      scrolled = settings.block === 'nearest'
    }
    await key('ArrowUp')
    assert(scrolled)
    assert.strictEqual(
      input().getAttribute('aria-controls'),
      panel().querySelector('[role="listbox"]').id
    )
    assert.strictEqual(
      document.getElementById(input().getAttribute('aria-activedescendant')),
      options()[1]
    )
    await key('ArrowDown')
    await key('Enter')
    assert.deepStrictEqual(changes[0], ['health'])
    assert.strictEqual(input().value, '')
    assert.strictEqual(document.activeElement, input())
    assert(panel().querySelector('[aria-label="移除標籤：Health"]'))
  })
  it('closes with Escape and masks the active descendant', async () => {
    await draw({ facets: { tags: [tag('health', 3)] } })
    await focus()
    await key('ArrowDown')
    await key('Escape')
    assert.strictEqual(options().length, 0)
    assert.strictEqual(input().getAttribute('aria-activedescendant'), null)
    assert.deepStrictEqual(changes, [])
  })
  it('accepts pointer selection and excludes already chosen IDs', async () => {
    await draw({ selected: ['health'] })
    await type('h')
    await wait()
    assert.deepStrictEqual(options().map(node => node.textContent), ['Housing'])
    await click(options()[0])
    assert.deepStrictEqual(changes[0], ['health', 'housing'])
  })
  it('displays only current facet counts, never dictionary lookup counts', async () => {
    await draw({ facets: { tags: [tag('health', 3, 'Health')] } })
    await type('h')
    await wait()
    assert.strictEqual(options()[0].textContent, 'Health（3）')
    assert.strictEqual(options()[1].querySelector('small'), null)
    assert(!panel().textContent.includes('999'))
    assert(!panel().textContent.includes('888'))
  })
  it('keeps unknown/zero selected IDs removable without fabricated counts', async () => {
    await draw({ selected: ['missing'] })
    const chip = panel().querySelector('[aria-label="已選標籤"]')
    assert.strictEqual(chip.querySelector('small'), null)
    await draw({ selected: ['missing'], facets: { tags: [] } })
    assert(chip.textContent.includes('（0）'))
    await click(chip.querySelector('button'))
    assert.deepStrictEqual(changes[0], [])
  })
  it('shows lookup failure but preserves selected tags and permits removal', async () => {
    transport = async () => {
      throw new Error('offline')
    }
    await draw({ selected: ['saved'] })
    await type('h')
    await wait()
    assert(panel().textContent.includes('標籤建議暫時無法載入'))
    assert(panel().querySelector('[aria-label="移除標籤：saved"]'))
    await click(panel().querySelector('[aria-label="移除標籤：saved"]'))
    assert.deepStrictEqual(changes[0], [])
  })
  it('rejects invalid API shapes using the real client validator', async () => {
    transport = async () => ({
      data: {
        status: 'success',
        data: { records: [{ id: 'invalid' }], meta: { total: 1 } },
      },
    })
    await draw()
    await type('h')
    await wait()
    assert.strictEqual(options().length, 0)
    assert(panel().textContent.includes('標籤建議暫時無法載入'))
  })
  it('renders no-match feedback', async () => {
    transport = async () => envelope([])
    await draw()
    await type('missing')
    await wait()
    assert(panel().textContent.includes('沒有可選取的標籤'))
  })
  it('deduplicates by ID and caps remote options at 20', async () => {
    transport = async () =>
      envelope([
        tag('0'),
        ...Array.from({ length: 25 }, (_, i) => tag(String(i))),
      ])
    await draw()
    await type('h')
    await wait()
    assert.strictEqual(options().length, 20)
    assert.strictEqual(
      new Set(options().map(node => node.textContent)).size,
      20
    )
  })
  it('enforces the selected limit while allowing removal and further selection', async () => {
    await draw({
      selected: Array.from({ length: 20 }, (_, i) => String(i)),
      facets: { tags: [tag('health', 3)] },
    })
    assert(input().readOnly)
    await focus()
    await key('ArrowDown')
    await key('Enter')
    assert.strictEqual(requests.length, 0)
    assert.deepStrictEqual(changes, [])
    await click(panel().querySelector('[aria-label="已選標籤"] button'))
    assert(!input().readOnly)
    await click(options()[0])
    assert.strictEqual(changes[1].length, 20)
    assert(changes[1].includes('health'))
  })
  it('renders unsafe tag names only as text', async () => {
    transport = async () =>
      envelope([tag('unsafe', 999, '<img src=x onerror=alert(1)>')])
    await draw()
    await type('h')
    await wait()
    assert.strictEqual(panel().querySelector('img'), null)
    assert(options()[0].textContent.includes('<img'))
    await click(options()[0])
    assert.strictEqual(panel().querySelector('img'), null)
  })
  it('treats prototype-like IDs as literal labels, never object properties', async () => {
    await draw({ selected: ['__proto__', 'constructor'] })
    await type('health')
    await wait()
    await click(options()[0])
    assert(panel().querySelector('[aria-label="移除標籤：__proto__"]'))
    assert(panel().querySelector('[aria-label="移除標籤：constructor"]'))
    assert.deepStrictEqual(changes[0], ['__proto__', 'constructor', 'health'])
  })
  it('does not reuse a selected label from another API origin', async () => {
    await draw()
    await type('health')
    await wait()
    await click(options()[0])
    assert(panel().querySelector('[aria-label="移除標籤：Health"]'))
    await draw({ apiOrigin: 'http://other.test' })
    assert.strictEqual(
      panel().querySelector('[aria-label="移除標籤：Health"]'),
      null
    )
    assert(panel().querySelector('[aria-label="移除標籤：health"]'))
  })
  it('resets active IDs when facet options change', async () => {
    await draw({ facets: { tags: [tag('first', 2)] } })
    await focus()
    await key('ArrowDown')
    assert(input().getAttribute('aria-activedescendant'))
    await draw({ facets: { tags: [tag('other', 1)] } })
    assert.strictEqual(input().getAttribute('aria-activedescendant'), null)
  })
  it('applies and removes tags through URL preserving other criteria and history rules', async () => {
    const now = Date.parse('2026-12-02T04:00:00Z')
    const index = createLocalSearchIndex(
      Array.from({ length: 23 }, (_, i) => ({
        id: String(i),
        slug: `post-${i}`,
        state: 'published',
        title: `Climate ${i}`,
        published_date: '2026-01-01T00:00:00Z',
        style: 'article',
        writers: [{ id: 'writer', name: 'Writer' }],
        categories: [{ id: 'politics', name: 'Politics' }],
        tags: i % 2 ? [tag('health', 0, 'Health')] : [],
      }))
    )
    const runtime = createSearchRuntime({
      now: () => now,
      createApi: () => ({
        search: async params => searchLocalIndex(index, params, { now }),
      }),
    })
    const store = createStore({ origins: { api: ORIGIN } }, '', false, {
      searchRuntime: runtime,
    })
    const params = {
      q: 'climate',
      categories: ['politics'],
      authors: ['writer'],
      sort: 'oldest',
      page: 2,
      from: '2020-01-01',
    }
    await store.actions.fetchSearch(params)
    const history = createMemoryHistory({
      initialEntries: ['/search' + serializeSearchQuery(params)],
    })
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
    await focus()
    await type('health')
    await wait()
    await key('ArrowDown')
    await key('Enter')
    const applied = parseSearchQuery(history.location.search)
    assert.deepStrictEqual(applied.tags, ['health'])
    assert.strictEqual(applied.page, 1)
    assert.strictEqual(applied.sort, 'oldest')
    assert.strictEqual(applied.from, '2020-01-01')
    assert.deepStrictEqual(applied.categories, ['politics'])
    assert.deepStrictEqual(applied.authors, ['writer'])
    assert.strictEqual(applied.q, 'climate')
    assert.strictEqual(host.querySelectorAll('article').length, 10)
    assert.deepStrictEqual(loadSearchHistory('guest').queries, [])
    await click(panel().querySelector('[aria-label="已選標籤"] button'))
    assert.deepStrictEqual(parseSearchQuery(history.location.search).tags, [])
    await act(async () => history.goBack())
    assert(panel().querySelector('[aria-label="移除標籤：Health"]'))
    assert.deepStrictEqual(loadSearchHistory('guest').queries, [])
  })
})
