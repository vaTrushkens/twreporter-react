/* global describe, it */
import assert from 'assert'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { Provider } from 'react-redux'
import { StaticRouter } from 'react-router-dom'
import { HelmetProvider } from 'react-helmet-async'
import Search from './Search'
import SearchResults from '../components/search/SearchResults'
import SearchResultCard from '../components/search/SearchResultCard'
import HighlightedText from '../components/search/HighlightedText'
import SortDropdown from '../components/search/SortDropdown'
import FilterPanel from '../components/search/FilterPanel'
import ActiveFilters from '../components/search/ActiveFilters'
import SearchHistory from '../components/search/SearchHistory'
import {
  getFacetOptions,
  countActiveFilters,
} from '../components/search/filter-options'
import createStore from '../redux/create-store'
import { createSearchRuntime } from '../redux/search'
import loadSearchPageData from '../data-loaders/search-page'
import { createLocalSearchIndex, searchLocalIndex } from '../utils/local-search'
import {
  normalizeSearchParams,
  serializeSearchQuery,
} from '../utils/search-query'
import Html from '../html'
import nock from 'nock'
import Express from 'express'
import http from 'http'
import axios from 'axios'
import initReduxStoreMiddleware from '../express/middlewares/init-redux-store'
import dataLoaderMiddleware from '../express/middlewares/data-loader'
import renderHTMLMiddleware from '../express/middlewares/render-html'

const NOW = Date.parse('2026-12-02T04:00:00Z')
const post = (id, extra = {}) => ({
  id,
  slug: `article-${id}`,
  state: 'published',
  style: 'article',
  title: `Climate title ${id}`,
  subtitle: 'Climate subtitle',
  content: { html: '<p>Climate policy body text</p>' },
  published_date: '2026-01-01T17:00:00Z',
  categories: [{ id: 'politics', name: 'Politics' }],
  writers: [{ id: 'writer', name: 'Writer Name' }],
  tags: [{ id: 'environment', name: 'Environment' }],
  hero_image: {
    resized_targets: { w400: { url: 'https://example.test/thumbnail.jpg' } },
  },
  ...extra,
})
const index = createLocalSearchIndex(
  Array.from({ length: 23 }, (_, i) => post(String(i).padStart(2, '0')))
)
const result = (params = {}) => searchLocalIndex(index, params, { now: NOW })
const wrap = element => (
  <StaticRouter location="/search">{element}</StaticRouter>
)

async function renderPage(params = {}, source = index) {
  const location = { search: serializeSearchQuery(params) }
  const runtime = createSearchRuntime({
    now: () => NOW,
    createApi: () => ({
      search: async applied => searchLocalIndex(source, applied, { now: NOW }),
    }),
  })
  const store = createStore(
    { origins: { api: 'http://search.test' } },
    '',
    false,
    { searchRuntime: runtime }
  )
  await loadSearchPageData({ location, store })
  const helmet = {}
  const html = renderToStaticMarkup(
    <StaticRouter location={'/search' + location.search}>
      <Provider store={store}>
        <HelmetProvider context={helmet}>
          <Search />
        </HelmetProvider>
      </Provider>
    </StaticRouter>
  )
  return { html, store, helmet: helmet.helmet }
}

describe('Native search SSR interface', () => {
  it('renders 10 cards, count, highlighted text, dates and authors before client JS', async () => {
    const { html } = await renderPage({ q: 'climate' })
    assert.strictEqual((html.match(/<article/g) || []).length, 10)
    assert(html.includes('找到 23 篇文章'))
    assert(html.includes('<mark>Climate</mark>'))
    assert(html.includes('2026/01/02'))
    assert(html.includes('Writer Name'))
    assert(/dateTime="2026-01-01T17:00:00(?:\.000)?Z"/i.test(html))
  })

  it('has a labeled search form and no Google CSE script or custom elements', async () => {
    const { html } = await renderPage()
    assert(html.includes('role="search"'))
    assert(html.includes('aria-label="搜尋關鍵字"'))
    assert(html.includes('name="q"'))
    assert(!/cse\.google|gcse:|gsc-search-box/.test(html))
  })

  it('renders a closed accessible combobox without reading history or requesting suggestions in SSR', async () => {
    assert.strictEqual(typeof window, 'undefined')
    const { html, store } = await renderPage({ q: 'climate' })
    assert(html.includes('role="combobox"'))
    assert(html.includes('aria-autocomplete="list"'))
    assert(html.includes('aria-expanded="false"'))
    assert(!html.includes('role="listbox"'))
    assert(!html.includes('aria-label="近期搜尋"'))
    assert(!JSON.stringify(store.getState()).includes('search-history'))
  })

  it('escapes local-history query text and explicitly labels its local-only scope', () => {
    const html = renderToStaticMarkup(
      <SearchHistory
        queries={['<img src=x onerror=alert(1)>']}
        available
        onSelect={() => {}}
        onRemove={() => {}}
        onClear={() => {}}
      />
    )
    assert(html.includes('&lt;img'))
    assert(!html.includes('<img'))
    assert(html.includes('不會同步至帳號伺服器'))
  })

  it('uses lazy, dimensioned thumbnails and does not send query referrers', async () => {
    const { html } = await renderPage()
    assert(html.includes('loading="lazy"'))
    assert(html.includes('width="240" height="160"'))
    assert(html.includes('referrerPolicy="no-referrer"'))
    assert(html.includes('src="https://example.test/thumbnail.jpg"'))
  })

  it('preserves applied query/filter/sort values in semantic pagination links', async () => {
    const { html } = await renderPage({
      q: 'climate',
      tags: ['environment'],
      sort: 'oldest',
    })
    assert(html.includes('aria-label="搜尋結果分頁"'))
    assert(html.includes('rel="next"'))
    assert(html.includes('tag=environment'))
    assert(html.includes('sort=oldest'))
    assert(html.includes('page=2'))
  })

  it('renders previous and next links on a middle page', async () => {
    const { html } = await renderPage({ page: 2 })
    assert(html.includes('rel="prev"'))
    assert(html.includes('rel="next"'))
    assert(html.includes('第 2 頁，共 3 頁'))
  })

  it('shows no next link on the final page and no pagination for one page', async () => {
    const last = await renderPage({ page: 3 })
    assert.strictEqual((last.html.match(/<article/g) || []).length, 3)
    assert(!last.html.includes('rel="next"'))
    const single = await renderPage({}, createLocalSearchIndex([post('only')]))
    assert(!single.html.includes('aria-label="搜尋結果分頁"'))
  })

  it('handles empty results and out-of-range pages without claiming an API error', async () => {
    const empty = await renderPage({ q: 'missing' })
    assert(empty.html.includes('找到 0 篇文章'))
    assert(empty.html.includes('找不到符合條件的文章'))
    assert(!empty.html.includes('role="alert"'))
    const outside = await renderPage({ q: 'climate', page: 99 })
    assert(outside.html.includes('回到第一頁'))
    assert(outside.html.includes('找到 23 篇文章'))
    assert(!outside.html.includes('page=99"'))
  })

  it('labels demo data and disables unmeasured popularity', async () => {
    const { html } = await renderPage()
    assert(html.includes('目前為示範搜尋資料'))
    assert(html.includes('value="popular" disabled=""'))
    const popular = await renderPage({ sort: 'popular' })
    assert(popular.html.includes('熱門排序暫無有效依據'))
  })

  it('enables popularity when counts exist, without labeling non-demo data as demo', () => {
    const data = result()
    data.meta.demo = false
    const html = renderToStaticMarkup(
      wrap(
        <SearchResults
          data={data}
          params={normalizeSearchParams()}
          status="succeeded"
          onRetry={() => {}}
        />
      )
    )
    assert(!html.includes('目前為示範搜尋資料'))
    const sort = renderToStaticMarkup(
      <SortDropdown value="popular" popularityAvailable onChange={() => {}} />
    )
    assert(!sort.includes('disabled=""'))
  })

  it('shows loading and retryable errors, distinguishing retained stale results', () => {
    const params = normalizeSearchParams()
    const loading = renderToStaticMarkup(
      wrap(
        <SearchResults params={params} status="loading" onRetry={() => {}} />
      )
    )
    assert(loading.includes('aria-busy="true"'))
    assert(loading.includes('搜尋中…'))
    const failed = renderToStaticMarkup(
      wrap(<SearchResults params={params} status="failed" onRetry={() => {}} />)
    )
    assert(failed.includes('role="alert"'))
    assert(failed.includes('重新載入'))
    assert(!failed.includes('找到 0'))
    const stale = renderToStaticMarkup(
      wrap(
        <SearchResults
          data={result()}
          params={params}
          status="failed"
          onRetry={() => {}}
        />
      )
    )
    assert(stale.includes('以下為先前載入的結果'))
    assert(stale.includes('先前找到 23 篇文章'))
  })

  it('uses local fallback images and does not invent unknown authors/read durations', () => {
    const card = searchLocalIndex(
      createLocalSearchIndex([
        post('a', {
          hero_image: null,
          writers: [],
          content: null,
          subtitle: '',
        }),
      ]),
      {},
      { now: NOW }
    ).records[0]
    const html = renderToStaticMarkup(wrap(<SearchResultCard result={card} />))
    assert(html.includes('src="/asset/logo.png"'))
    assert(html.includes('作者資料未提供'))
    assert(!html.includes('分鐘閱讀'))
  })

  it('supports camelCase resized images and rejects code/data image URLs', () => {
    const card = result().records[0]
    card.image = { resizedTargets: { mobile: { url: '/asset/example.jpg' } } }
    assert(
      renderToStaticMarkup(wrap(<SearchResultCard result={card} />)).includes(
        'src="/asset/example.jpg"'
      )
    )
    card.image = { url: 'javascript:alert(1)' }
    assert(
      renderToStaticMarkup(wrap(<SearchResultCard result={card} />)).includes(
        'src="/asset/logo.png"'
      )
    )
  })

  it('escapes result text instead of interpreting highlight segments as HTML', () => {
    const html = renderToStaticMarkup(
      <HighlightedText
        segments={[
          { text: '<img src=x onerror=alert(1)>', match: true },
          { text: ' & text', match: false },
        ]}
      />
    )
    assert(html.includes('<mark>&lt;img'))
    assert(!html.includes('<img'))
    assert(html.includes('&amp; text'))
  })

  it('sets a query-specific title and canonical URL for the applied state', async () => {
    const params = { q: 'climate', page: 2, sort: 'oldest' }
    const { helmet } = await renderPage(params)
    assert(helmet.title.toString().includes('搜尋「climate」'))
    assert(
      helmet.priority
        .toString()
        .includes(
          'rel="canonical" href="https://www.twreporter.org/search?q=climate&amp;sort=oldest&amp;page=2"'
        )
    )
  })

  it('renders all selected facet groups, dates and removal controls in SSR HTML', async () => {
    const { html } = await renderPage({
      categories: ['politics'],
      authors: ['writer'],
      tags: ['environment'],
      types: ['article'],
      from: '2026-01-01',
      to: '2026-01-03',
    })
    assert(html.includes('aria-label="文章篩選"'))
    assert(/<details[^>]*open=""/.test(html))
    for (const field of ['categories', 'authors', 'types']) {
      assert(new RegExp(`<input[^>]*name="${field}"[^>]*checked=""`).test(html))
    }
    assert(html.includes('aria-label="已選標籤"'))
    assert(
      /<input[^>]*role="combobox"[^>]*aria-label="搜尋標籤選項"[^>]*aria-expanded="false"/.test(
        html
      )
    )
    for (const label of [
      '分類：Politics',
      '作者：Writer Name',
      '標籤：Environment',
      '內容類型：文字報導',
      '日期：2026-01-01 至 2026-01-03',
    ]) {
      assert(html.includes(`aria-label="移除${label}"`))
    }
    assert(html.includes('value="2026-01-03"'))
    assert(html.includes('台北時間（UTC+08:00）'))
    assert(html.includes('找到 23 篇文章'))
  })

  it('retains selected zero-count checkboxes when the filtered result is empty', async () => {
    const { html } = await renderPage({ authors: ['unknown'] })
    const checkbox = html.match(
      /<input[^>]*name="authors"[^>]*value="unknown"[^>]*>/
    )[0]
    assert(checkbox.includes('checked=""'))
    assert(!checkbox.includes('disabled'))
    assert(html.includes('aria-label="移除作者：unknown"'))
    assert(html.includes('找到 0 篇文章'))
  })

  it('renders relative date selection and chip using the same URL preset', async () => {
    const { html } = await renderPage({ datePreset: 'year' })
    assert(html.includes('value="year" selected=""'))
    assert(html.includes('aria-label="移除日期：最近一年"'))
    assert(html.includes('找到 23 篇文章'))
  })

  it('does not fabricate zero counts before facets load, and counts only applied filters', () => {
    const params = normalizeSearchParams({
      q: 'climate',
      authors: ['unknown'],
      tags: ['environment'],
      from: '2026-01-01',
      sort: 'oldest',
      page: 2,
    })
    assert.strictEqual(countActiveFilters(params), 3)
    assert.strictEqual(
      getFacetOptions('authors', null, params.authors)[0].count,
      null
    )
    const html = renderToStaticMarkup(
      <FilterPanel params={params} status="loading" onChange={() => {}} />
    )
    assert(html.includes('篩選統計尚未載入'))
    assert(!html.includes('（0）'))
    const selected = html.match(/<input[^>]*value="unknown"[^>]*>/)[0]
    assert(selected.includes('checked=""'))
    assert(!selected.includes('disabled'))
  })

  it('labels stale facet statistics after a failed refresh', () => {
    const html = renderToStaticMarkup(
      <FilterPanel
        params={normalizeSearchParams()}
        facets={result().facets}
        status="failed"
        onChange={() => {}}
      />
    )
    assert(html.includes('以下為先前載入的篩選統計'))
  })

  it('escapes facet names and active chips, and hides the empty active-filter section', async () => {
    const source = createLocalSearchIndex([
      post('unsafe', {
        tags: [{ id: 'environment', name: '<svg onload=alert(1)>' }],
      }),
    ])
    const { html } = await renderPage({ tags: ['environment'] }, source)
    assert(html.includes('&lt;svg onload=alert(1)&gt;'))
    assert(!html.includes('<svg onload='))
    assert.strictEqual(
      renderToStaticMarkup(
        <ActiveFilters
          params={normalizeSearchParams()}
          onChange={() => {}}
          onClear={() => {}}
        />
      ),
      ''
    )
  })

  it('serves native cards through the current store, data-loader and application SSR middleware', async () => {
    const scope = nock('http://localhost:8080')
      .get('/v2/search')
      .query({ q: 'climate' })
      .reply(200, { status: 'success', data: result({ q: 'climate' }) })
    // Only asset metadata is a fixture: render the real App, routes and HTML shell.
    const stats = {
      publicPath: '/',
      outputPath: '/tmp',
      chunks: [
        { id: 'main', files: ['main.js'] },
        { id: 'search-page', files: ['search.js'] },
      ],
      namedChunkGroups: {
        main: { assets: ['main.js'], chunks: ['main'], childAssets: {} },
        'search-page': {
          assets: ['search.js'],
          chunks: ['search-page'],
          childAssets: {},
        },
      },
    }
    const app = Express()
    app.use((req, res, next) => {
      req.test = {}
      next()
    })
    app.use(initReduxStoreMiddleware('test', { releaseBranch: 'master' }))
    app.use(dataLoaderMiddleware('test'))
    app.use(
      renderHTMLMiddleware(
        'test',
        {
          javascripts: {
            manifest: '/manifest.js',
            vendors: [],
            main: '/main.js',
          },
          stylesheets: [],
        },
        stats,
        { releaseBranch: 'master' }
      )
    )
    app.use((req, res) => {
      res.send(req.test.html)
    })
    const server = http.createServer(app)
    try {
      await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
      const response = await axios.get(
        `http://127.0.0.1:${server.address().port}/search?q=climate`,
        { proxy: false, maxRedirects: 0 }
      )
      assert.strictEqual(response.status, 200)
      assert.strictEqual((response.data.match(/<article/g) || []).length, 10)
      assert(response.data.includes('找到 23 篇文章'))
      assert(response.data.includes('window.__REDUX_STATE__='))
      assert(!response.data.includes('cse.google.com'))
      scope.done()
    } finally {
      nock.cleanAll()
      await new Promise(resolve => server.close(resolve))
    }
  })

  it('omits private history from real HTML/state while retaining it in the live store', async () => {
    const page = await renderPage({ q: 'climate' })
    const privateState = {
      ...page.store.getState(),
      searchHistory: {
        scope: 'guest',
        ready: true,
        available: true,
        error: '',
        queries: ['private-stage13-sentinel'],
      },
    }
    const store = { ...page.store, getState: () => privateState }
    const markup = renderToStaticMarkup(
      <StaticRouter location="/search?q=climate">
        <Provider store={store}>
          <HelmetProvider>
            <Search />
          </HelmetProvider>
        </Provider>
      </StaticRouter>
    )
    const html = renderToStaticMarkup(
      <Html
        contentMarkup={markup}
        store={store}
        helmet={page.helmet}
        scripts={[]}
        styles={[]}
        styleElement={[]}
        scriptElement={[]}
      />
    )
    assert(!html.includes('private-stage13-sentinel'))
    assert(!html.includes('searchHistory'))
    assert(!markup.includes('aria-label="近期搜尋"'))
    assert.strictEqual((html.match(/<article/g) || []).length, 10)
    assert(html.includes('window.__REDUX_STATE__='))
    assert.deepStrictEqual(store.getState().searchHistory.queries, [
      'private-stage13-sentinel',
    ])
  })

  it('preserves native cards and the prefetched state in the real HTML shell', async () => {
    const page = await renderPage({ q: 'climate' })
    const html = renderToStaticMarkup(
      <Html
        contentMarkup={page.html}
        store={page.store}
        helmet={page.helmet}
        scripts={[]}
        styles={[]}
        styleElement={[]}
        scriptElement={[]}
      />
    )
    assert.strictEqual((html.match(/<article/g) || []).length, 10)
    assert(html.includes('window.__REDUX_STATE__='))
    assert(html.includes('<mark>Climate</mark>'))
    assert(!html.includes('cse.google.com'))
  })
})
