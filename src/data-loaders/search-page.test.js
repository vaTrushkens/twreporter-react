/* global describe, it */
import assert from 'assert'
import http from 'http'
import axios from 'axios'
import Express from 'express'
import nock from 'nock'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import vm from 'vm'
import { matchPath } from 'react-router-dom'
import loadSearchPageData from './search-page'
import dataLoaders from './index'
import getRoutes from '../routes'
import dataLoaderMiddleware from '../express/middlewares/data-loader'
import createStore from '../redux/create-store'
import { createSearchRuntime, selectSearchData } from '../redux/search'
import { createSearchApi, SearchApiError } from '../api/search'
import createMockSearchRouter from '../mock-api/search'
import {
  normalizeSearchParams,
  serializeSearchQuery,
} from '../utils/search-query'
import Html from '../html'
import loggerFactory from '../logger'

const ORIGIN = 'http://search.test'
const NOW = 100000
const emptyResult = (page = 1) => ({
  records: [],
  meta: { total: 0, page, pageSize: 10, totalPages: 0 },
  facets: { categories: [], authors: [], tags: [], types: [] },
})

function makeStore(handler = async params => emptyResult(params.page)) {
  const calls = []
  const runtime = createSearchRuntime({
    now: () => NOW,
    createApi: ({ apiOrigin }) => ({
      search: (params, options) => {
        calls.push({ apiOrigin, params, options })
        return handler(params)
      },
    }),
  })
  return {
    calls,
    store: createStore({ origins: { api: ORIGIN } }, '', false, {
      searchRuntime: runtime,
    }),
  }
}

function runMiddleware(store, originalUrl) {
  const req = {
    path: originalUrl.split('?')[0],
    protocol: 'http',
    originalUrl,
    get: () => 'localhost:3000',
    test: { reduxStore: store },
  }
  return new Promise((resolve, reject) => {
    dataLoaderMiddleware('test')(
      req,
      {
        redirect: path => resolve({ redirect: path }),
      },
      error => (error ? reject(error) : resolve({ redirect: null }))
    )
  })
}

describe('Search page SSR loader', () => {
  it('is registered on the exact existing search route and exported with other loaders', () => {
    const route = getRoutes().find(item => item.path === '/search')
    assert.strictEqual(dataLoaders.loadSearchPageData, loadSearchPageData)
    assert.strictEqual(route.loadData, loadSearchPageData)
    assert.strictEqual(route.exact, true)
    assert(matchPath('/search', route))
    assert(matchPath('/search/', route))
    assert.strictEqual(matchPath('/search/unknown', route), null)
  })

  it('parses all URL criteria with the common contract before calling Redux', async () => {
    const { store, calls } = makeStore()
    const params = {
      q: '台灣 "climate policy"',
      categories: ['culture', 'politics'],
      authors: ['b', 'a'],
      tags: ['tag1'],
      types: ['photo'],
      from: '2026-01-01',
      to: '2026-12-31',
      sort: 'newest',
      page: 2,
    }
    await loadSearchPageData({
      location: { search: serializeSearchQuery(params) + '&utm_source=test' },
      store,
    })
    assert.deepStrictEqual(calls[0].params, normalizeSearchParams(params))
    assert.strictEqual(calls[0].apiOrigin, ORIGIN)
    assert.strictEqual(store.getState().search.status, 'succeeded')
    assert.strictEqual(selectSearchData(store.getState()).meta.page, 2)
  })

  it('accepts a missing location as a valid empty query', async () => {
    const { store, calls } = makeStore()
    const result = await loadSearchPageData({ store })
    assert.strictEqual(result.meta.total, 0)
    assert.deepStrictEqual(calls[0].params, normalizeSearchParams())
  })

  it('normalizes repeated parameters and invalid page values consistently', async () => {
    const { store, calls } = makeStore()
    await loadSearchPageData({
      location: {
        search: '?author=b&author=a&author=a&page=invalid&sort=unknown',
      },
      store,
    })
    assert.deepStrictEqual(calls[0].params.authors, ['a', 'b'])
    assert.strictEqual(calls[0].params.page, 1)
    assert.strictEqual(calls[0].params.sort, 'relevance')
  })

  it('retains a relative date preset for the API to resolve', async () => {
    const { store, calls } = makeStore()
    await loadSearchPageData({
      location: { search: '?period=week&from=2026-01-01' },
      store,
    })
    assert.strictEqual(calls[0].params.datePreset, 'week')
    assert.strictEqual(calls[0].params.from, '')
  })

  it('does not resolve before API data has populated the request-local store', async () => {
    let finish
    const pending = new Promise(resolve => {
      finish = resolve
    })
    const { store } = makeStore(() => pending)
    let completed = false
    const loading = loadSearchPageData({ store }).then(() => {
      completed = true
    })
    await Promise.resolve()
    assert.strictEqual(completed, false)
    assert.strictEqual(store.getState().search.status, 'loading')
    finish(emptyResult())
    await loading
    assert.strictEqual(completed, true)
    assert.strictEqual(store.getState().search.status, 'succeeded')
  })

  it('uses the Redux cache when the same criteria are loaded again', async () => {
    const { store, calls } = makeStore()
    const props = { location: { search: '?q=climate' }, store }
    await loadSearchPageData(props)
    await loadSearchPageData(props)
    assert.strictEqual(calls.length, 1)
  })
  ;[404, 503].forEach(status => {
    it(`adapts upstream ${status} into a valid SSR failure rather than a page 404`, async () => {
      const { store } = makeStore(async () => {
        throw new SearchApiError('API unavailable', 'SEARCH_HTTP_ERROR', status)
      })
      await assert.rejects(loadSearchPageData({ store }), error => {
        assert(error instanceof Error)
        assert.deepStrictEqual(error.payload.error, {
          statusCode: 500,
          code: 'SEARCH_HTTP_ERROR',
          message: 'API unavailable',
          apiStatus: status,
        })
        return true
      })
      assert.strictEqual(store.getState().search.status, 'failed')
      assert.strictEqual(selectSearchData(store.getState()), null)
    })
  })

  it('adapts timeout and unexpected errors without fabricating successful results', async () => {
    for (const error of [
      new SearchApiError('Timeout', 'SEARCH_TIMEOUT'),
      new Error('Unexpected'),
    ]) {
      const { store } = makeStore(async () => {
        throw error
      })
      await assert.rejects(loadSearchPageData({ store }), failure => {
        assert.strictEqual(failure.payload.error.statusCode, 500)
        assert.strictEqual(failure.payload.error.apiStatus, null)
        return true
      })
      assert.deepStrictEqual(store.getState().search.cache, {})
    }
  })

  it('uses the real API adapter with the supplied SSR origin', async () => {
    nock.disableNetConnect()
    const scope = nock(ORIGIN)
      .get('/v2/search')
      .query({ q: 'climate', page: '3' })
      .reply(200, { status: 'success', data: emptyResult(3) })
    try {
      const store = createStore({ origins: { api: ORIGIN } })
      await loadSearchPageData({
        location: { search: '?q=climate&page=3' },
        store,
      })
      assert(scope.isDone())
      assert.strictEqual(selectSearchData(store.getState()).meta.page, 3)
    } finally {
      nock.cleanAll()
      nock.enableNetConnect()
    }
  })

  it('keeps simultaneous SSR requests in separate stores', async () => {
    const first = makeStore()
    const second = makeStore()
    await Promise.all([
      loadSearchPageData({
        location: { search: '?q=first' },
        store: first.store,
      }),
      loadSearchPageData({
        location: { search: '?q=second' },
        store: second.store,
      }),
    ])
    assert.strictEqual(first.store.getState().search.params.q, 'first')
    assert.strictEqual(second.store.getState().search.params.q, 'second')
    assert.strictEqual(first.calls.length, 1)
    assert.strictEqual(second.calls.length, 1)
  })

  it('restores serialized SSR data on the client without an immediate refetch', async () => {
    const server = makeStore()
    const location = { search: '?q=climate&page=2' }
    await loadSearchPageData({ location, store: server.store })
    let calls = 0
    const runtime = createSearchRuntime({
      now: () => NOW + 1,
      createApi: () => ({
        search: async () => {
          calls++
          return emptyResult(2)
        },
      }),
    })
    const client = createStore(
      JSON.parse(JSON.stringify(server.store.getState())),
      '',
      false,
      { searchRuntime: runtime }
    )
    await loadSearchPageData({ location, store: client })
    assert.strictEqual(calls, 0)
    assert.strictEqual(selectSearchData(client.getState()).meta.page, 2)
  })

  it('requires no browser globals and calls only the public search operation', async () => {
    assert.strictEqual(typeof window, 'undefined')
    assert.strictEqual(typeof document, 'undefined')
    assert.strictEqual(typeof localStorage, 'undefined')
    const { store, calls } = makeStore()
    await loadSearchPageData({ store })
    assert.strictEqual(calls.length, 1)
  })
})

describe('Search in the existing SSR middleware', () => {
  it('runs the route loader before continuing to HTML rendering', async () => {
    const { store } = makeStore()
    const result = await runMiddleware(store, '/search?q=climate&page=2')
    assert.strictEqual(result.redirect, null)
    assert.strictEqual(store.getState().search.status, 'succeeded')
    assert.strictEqual(selectSearchData(store.getState()).meta.page, 2)
  })

  it('passes encoded special characters through the full URL parsing chain', async () => {
    const q = '台灣 & "climate policy" + 🌏'
    const { store } = makeStore()
    await runMiddleware(store, '/search' + serializeSearchQuery({ q }))
    assert.strictEqual(store.getState().search.params.q, q)
  })

  it('continues normally for a valid empty result', async () => {
    const { store } = makeStore()
    assert.deepStrictEqual(await runMiddleware(store, '/search'), {
      redirect: null,
    })
    assert.strictEqual(selectSearchData(store.getState()).meta.total, 0)
  })

  it('redirects API failures to /error/500, never /error/undefined', async () => {
    const { store } = makeStore(async () => {
      throw new SearchApiError('Unavailable', 'SEARCH_HTTP_ERROR', 503)
    })
    const logger = loggerFactory.getLogger()
    const original = logger.errorReport
    const reports = []
    logger.errorReport = report => reports.push(report)
    try {
      const result = await runMiddleware(store, '/search?q=climate')
      assert.strictEqual(result.redirect, '/error/500')
      assert.strictEqual(reports.length, 1)
      assert.strictEqual(reports[0].report.statusCode, 500)
    } finally {
      logger.errorReport = original
    }
  })

  it('does not preload search data for an unknown nested path', async () => {
    const { store, calls } = makeStore()
    await runMiddleware(store, '/search/unknown?q=climate')
    assert.strictEqual(calls.length, 0)
  })

  it('prefetches over HTTP and reuses the resulting SSR cache in a new client store', async () => {
    let requests = 0
    const app = Express()
    app.use((req, res, next) => {
      requests++
      next()
    })
    app.use(
      '/v2/search',
      createMockSearchRouter({
        posts: [
          {
            id: 'article',
            slug: 'climate-article',
            state: 'published',
            title: '台灣 climate',
            content: { html: '<p>Climate policy</p>' },
            published_date: '2020-01-01T00:00:00Z',
            style: 'article',
          },
        ],
      })
    )
    const server = http.createServer(app)
    await new Promise((resolve, reject) => {
      server.once('error', reject)
      server.listen(0, '127.0.0.1', resolve)
    })
    try {
      const origin = `http://127.0.0.1:${server.address().port}`
      const runtime = () =>
        createSearchRuntime({
          createApi: options =>
            createSearchApi({
              ...options,
              httpClient: axios.create({ proxy: false }),
            }),
        })
      const store = createStore({ origins: { api: origin } }, '', false, {
        searchRuntime: runtime(),
      })
      await runMiddleware(store, '/search?q=climate')
      assert.strictEqual(
        selectSearchData(store.getState()).records[0].title,
        '台灣 climate'
      )
      const client = createStore(
        JSON.parse(JSON.stringify(store.getState())),
        '',
        false,
        { searchRuntime: runtime() }
      )
      await loadSearchPageData({
        location: { search: '?q=climate' },
        store: client,
      })
      assert.strictEqual(requests, 1)
      assert.strictEqual(selectSearchData(client.getState()).meta.total, 1)
    } finally {
      await new Promise(resolve => server.close(resolve))
    }
  })

  it('roundtrips search state through the real HTML shell without corrupting characters', async () => {
    const q =
      '台灣 & "climate policy" < > &amp; 🌏 </script><script>window.injected=true</script>'
    const { store } = makeStore()
    await loadSearchPageData({
      location: { search: serializeSearchQuery({ q }) },
      store,
    })
    const emptyHelmet = () => ({ toComponent: () => [] })
    const helmet = Object.fromEntries(
      ['base', 'title', 'priority', 'meta', 'link', 'script'].map(key => [
        key,
        emptyHelmet(),
      ])
    )
    const html = renderToStaticMarkup(
      React.createElement(Html, {
        store,
        contentMarkup: '',
        scripts: [],
        styles: [],
        scriptElement: [],
        styleElement: [],
        helmet,
      })
    )
    const script = html.match(
      /<script[^>]*>(window\.__REDUX_STATE__=[\s\S]*?)<\/script>/
    )
    assert(script, 'SSR Redux state script must be present')
    const context = { window: {} }
    vm.runInNewContext(script[1], context, { timeout: 1000 })
    assert.strictEqual(context.window.__REDUX_STATE__.search.params.q, q)
    assert.strictEqual(
      context.window.__REDUX_STATE__.search.status,
      'succeeded'
    )
    assert.strictEqual(context.window.injected, undefined)
  })
})
