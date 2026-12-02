/* global describe, it, beforeEach, afterEach */
import assert from 'assert'
import axios from 'axios'
import nock from 'nock'
import { createSearchApi, SearchApiError } from './search'
import { createLocalSearchIndex, searchLocalIndex } from '../utils/local-search'
import { SEARCH_API_TIMEOUT } from '../constants/search'

const ORIGIN = 'http://search.test'
const NOW = Date.parse('2026-12-02T04:00:00Z')
const envelope = data => ({ status: 'success', data })
const validResults = () =>
  searchLocalIndex(
    createLocalSearchIndex([
      {
        id: 'a',
        slug: 'article-a',
        state: 'published',
        title: 'Climate',
        style: 'article',
        published_date: '2026-01-01T00:00:00Z',
        content: { html: '<p>Climate body</p>' },
      },
    ]),
    {},
    { now: NOW }
  )
const queryList = () => ({
  records: [{ query: 'climate' }],
  meta: { total: 1, demo: true },
})
const facetList = () => ({
  records: [{ id: 'a', name: 'Name', count: 1 }],
  meta: { total: 1 },
})

async function expectError(promise, code, status) {
  try {
    await promise
    assert.fail('Expected a search API error')
  } catch (error) {
    assert(error instanceof SearchApiError, error.message)
    assert.strictEqual(error.code, code)
    assert.strictEqual(error.status, status)
  }
}

describe('Search API client', () => {
  let api
  beforeEach(() => {
    nock.disableNetConnect()
    api = createSearchApi({
      apiOrigin: ORIGIN,
      httpClient: axios.create({ proxy: false }),
    })
  })
  afterEach(() => {
    const pending = nock.pendingMocks()
    nock.cleanAll()
    nock.enableNetConnect()
    assert.deepStrictEqual(pending, [], 'All expected HTTP calls must be made')
  })

  it('uses the supplied origin and shared canonical query serialization', async () => {
    nock(ORIGIN)
      .get('/v2/search')
      .query({ q: '台灣 & climate', author: ['a', 'b'], page: '2' })
      .reply(
        200,
        envelope({
          ...validResults(),
          records: [],
          meta: { ...validResults().meta, page: 2 },
        })
      )
    const result = await api.search({
      q: '台灣 & climate',
      authors: ['b', 'a', 'b'],
      page: 2,
    })
    assert.strictEqual(result.meta.page, 2)
  })

  it('normalizes a trailing slash without doubling path separators', async () => {
    const client = createSearchApi({
      apiOrigin: ORIGIN + '/',
      httpClient: axios.create({ proxy: false }),
    })
    nock(ORIGIN)
      .get('/v2/search')
      .reply(200, envelope(validResults()))
    assert.strictEqual((await client.search()).records[0].id, 'a')
  })

  it('does not choose a default environment or accept unsafe origin forms', () => {
    ;[
      undefined,
      null,
      '',
      '/api',
      'file:///tmp/data',
      'ftp://search.test',
      'https://name:password@search.test',
      ORIGIN + '/v2',
      ORIGIN + '?q=x',
      ORIGIN + '#hash',
    ].forEach(apiOrigin => {
      assert.throws(() => createSearchApi({ apiOrigin }), TypeError)
    })
    assert.throws(
      () => createSearchApi({ apiOrigin: ORIGIN, httpClient: {} }),
      TypeError
    )
  })

  it('passes a finite timeout, disables cross-origin credentials and forwards CancelToken', async () => {
    const source = axios.CancelToken.source()
    let called = false
    const client = createSearchApi({
      apiOrigin: ORIGIN,
      httpClient: {
        get: async (url, options) => {
          called = true
          assert.strictEqual(url, ORIGIN + '/v2/search')
          assert.strictEqual(options.timeout, SEARCH_API_TIMEOUT)
          assert.strictEqual(options.withCredentials, false)
          assert.strictEqual(options.cancelToken, source.token)
          return { status: 200, data: envelope(validResults()) }
        },
      },
    })
    await client.search({}, { cancelToken: source.token })
    assert(called)
  })

  it('supports the suggestions and popular query contracts', async () => {
    nock(ORIGIN)
      .get('/v2/search/suggestions')
      .query({ q: 'climate' })
      .reply(200, envelope(queryList()))
    nock(ORIGIN)
      .get('/v2/search/popular')
      .reply(200, envelope(queryList()))
    assert.strictEqual(
      (await api.getSuggestions('climate')).records[0].query,
      'climate'
    )
    assert.strictEqual((await api.getPopular()).records[0].query, 'climate')
  })

  it('supports author/tag lookups and filter dictionaries', async () => {
    nock(ORIGIN)
      .get('/v2/search/authors')
      .query({ q: 'writer' })
      .reply(200, envelope(facetList()))
    nock(ORIGIN)
      .get('/v2/search/tags')
      .query({ q: 'tag' })
      .reply(200, envelope(facetList()))
    nock(ORIGIN)
      .get('/v2/search/filters')
      .reply(
        200,
        envelope({
          categories: facetList().records,
          types: [],
          meta: { total: 1 },
        })
      )
    assert.strictEqual((await api.getAuthors('writer')).records[0].id, 'a')
    assert.strictEqual((await api.getTags('tag')).records[0].id, 'a')
    assert.strictEqual((await api.getFilters()).categories.length, 1)
  })

  it('accepts a genuinely empty search result', async () => {
    const empty = searchLocalIndex([], {}, { now: NOW })
    nock(ORIGIN)
      .get('/v2/search')
      .reply(200, envelope(empty))
    assert.strictEqual((await api.search()).meta.total, 0)
  })

  it('rejects HTML, missing envelopes and application-level errors in HTTP 200', async () => {
    for (const body of [
      '<html>not an API</html>',
      {},
      { status: 'error', data: validResults() },
    ]) {
      nock(ORIGIN)
        .get('/v2/search')
        .reply(200, body)
      await expectError(api.search(), 'SEARCH_INVALID_RESPONSE', 200)
    }
  })

  it('rejects malformed search totals, cards, facets and pagination', async () => {
    const invalid = [
      result => {
        result.meta.total = -1
      },
      result => {
        result.meta.page = 0
      },
      result => {
        result.meta.pageSize = 100
      },
      result => {
        result.meta.totalPages = 9
      },
      result => {
        result.records = []
      },
      result => {
        result.records[0].authors = null
      },
      result => {
        result.records[0].views = -1
      },
      result => {
        result.records[0].publishedDate = 'invalid'
      },
      result => {
        result.facets.tags = [{ id: 'x', name: 'X', count: -1 }]
      },
      result => {
        result.records[0].highlights.title = [{ text: 'wrong', match: true }]
      },
    ]
    for (const corrupt of invalid) {
      const result = validResults()
      corrupt(result)
      nock(ORIGIN)
        .get('/v2/search')
        .reply(200, envelope(result))
      await expectError(api.search(), 'SEARCH_INVALID_RESPONSE', 200)
    }
  })

  it('rejects malformed suggestions, facets and lookup totals', async () => {
    nock(ORIGIN)
      .get('/v2/search/suggestions')
      .query({ q: 'test' })
      .reply(200, envelope({ records: [{ query: 42 }], meta: { total: 1 } }))
    await expectError(
      api.getSuggestions('test'),
      'SEARCH_INVALID_RESPONSE',
      200
    )
    nock(ORIGIN)
      .get('/v2/search/authors')
      .reply(200, envelope({ ...facetList(), meta: { total: 0 } }))
    await expectError(api.getAuthors(''), 'SEARCH_INVALID_RESPONSE', 200)
    nock(ORIGIN)
      .get('/v2/search/filters')
      .reply(200, envelope({ categories: [], types: null, meta: { total: 0 } }))
    await expectError(api.getFilters(), 'SEARCH_INVALID_RESPONSE', 200)
  })

  it('rejects an empty transport response rather than throwing an unrelated TypeError', async () => {
    const client = createSearchApi({
      apiOrigin: ORIGIN,
      httpClient: { get: async () => null },
    })
    await expectError(client.search(), 'SEARCH_INVALID_RESPONSE', null)
  })

  it('preserves HTTP status without falling back to mocks', async () => {
    nock(ORIGIN)
      .get('/v2/search')
      .reply(503, {
        status: 'error',
        error: { message: 'Temporarily unavailable' },
      })
    await expectError(api.search(), 'SEARCH_HTTP_ERROR', 503)
  })

  it('distinguishes connection failures and timeouts', async () => {
    nock(ORIGIN)
      .get('/v2/search')
      .replyWithError({ code: 'ECONNREFUSED', message: 'refused' })
    await expectError(api.search(), 'SEARCH_NETWORK_ERROR', null)
    nock(ORIGIN)
      .get('/v2/search')
      .replyWithError({ code: 'ECONNABORTED', message: 'timeout' })
    await expectError(api.search(), 'SEARCH_TIMEOUT', null)
  })

  it('preserves Axios cancellation so callers can ignore obsolete requests', async () => {
    const source = axios.CancelToken.source()
    source.cancel('obsolete')
    try {
      await api.search({}, { cancelToken: source.token })
      assert.fail('Expected cancellation')
    } catch (error) {
      assert(axios.isCancel(error))
      assert.strictEqual(error.message, 'obsolete')
    }
  })
})
