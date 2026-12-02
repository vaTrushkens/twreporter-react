/* global describe, it, before, after, afterEach */
import assert from 'assert'
import http from 'http'
import axios from 'axios'
import Express from 'express'
import createMockSearchRouter from './search'
import { createSearchApi } from '../api/search'
import { SEARCH_URL_MAX_LENGTH } from '../constants/search'

const NOW = Date.parse('2026-12-02T04:00:00Z')
const entity = id => ({ id, name: `Name ${id}` })
const fixture = (id, extra = {}) => ({
  id,
  slug: `slug-${id}`,
  state: 'published',
  title: `climate policy ${id}`,
  style: 'article',
  published_date: '2026-12-01T00:00:00Z',
  content: { html: '<p>climate policy body</p>' },
  category_set: [{ category: entity('politics') }],
  writers: [entity('common'), entity(`a-${id}`)],
  tags: [entity(`t-${id}`)],
  ...extra,
})

describe('Mock search HTTP API', () => {
  let server, origin, client, api
  let clock = NOW
  const posts = Array.from({ length: 30 }, (_, i) =>
    fixture(String(i).padStart(2, '0'))
  )
  posts.push(fixture('duplicate-title', { title: posts[0].title }))
  posts.push(
    fixture('photo', { title: 'photo story', style: 'article:v2:photo' })
  )
  posts.push(fixture('draft', { state: 'draft', title: 'draft secret' }))
  posts.push(
    fixture('future', {
      title: 'future secret',
      published_date: '2030-01-01T00:00:00Z',
    })
  )

  before(done => {
    const app = Express()
    app.use('/v2/search', createMockSearchRouter({ posts, now: () => clock }))
    // Let overlong URLs reach our router's limit rather than Node's header limit.
    server = http.createServer({ maxHeaderSize: 65536 }, app)
    server.listen(0, '127.0.0.1', () => {
      origin = `http://127.0.0.1:${server.address().port}`
      client = axios.create({ proxy: false, validateStatus: () => true })
      api = createSearchApi({
        apiOrigin: origin,
        httpClient: axios.create({ proxy: false }),
      })
      done()
    })
    server.on('error', done)
  })
  after(done => server.close(done))
  afterEach(() => {
    clock = NOW
  })
  const get = path => client.get(`${origin}/v2/search${path}`)

  it('returns a success envelope, 10 cards, totals, facets and no-store', async () => {
    const response = await get('')
    assert.strictEqual(response.status, 200)
    assert.strictEqual(response.data.status, 'success')
    assert.strictEqual(response.data.data.records.length, 10)
    assert.strictEqual(response.data.data.meta.total, 32)
    assert.strictEqual(response.data.data.meta.demo, true)
    assert.strictEqual(
      response.data.data.facets.authors.find(value => value.id === 'common')
        .count,
      32
    )
    assert.strictEqual(response.headers['cache-control'], 'no-store')
  })

  it('accepts repeated filters, quoted queries, sort and one-based pages', async () => {
    const response = await get(
      '?q=%22climate%20policy%22&author=a-00&author=a-01&sort=oldest&page=1'
    )
    assert.deepStrictEqual(
      response.data.data.records.map(record => record.id),
      ['00', '01']
    )
    assert.strictEqual(response.data.data.meta.total, 2)
  })

  it('supports qs bracket arrays and normalizes invalid pagination', async () => {
    const response = await get('?author[0]=a-00&author[1]=a-01&page=abc')
    assert.strictEqual(response.data.data.meta.total, 2)
    assert.strictEqual(response.data.data.meta.page, 1)
  })

  it('does not confuse an unknown query with API failure', async () => {
    const response = await get('?q=no-such-term')
    assert.strictEqual(response.status, 200)
    assert.strictEqual(response.data.status, 'success')
    assert.deepStrictEqual(response.data.data.records, [])
    assert.strictEqual(response.data.data.meta.total, 0)
  })

  it('uses current request time for relative periods', async () => {
    const first = await get('?period=day')
    assert.strictEqual(first.data.data.meta.total, 0)
    clock = Date.parse('2026-12-01T04:00:00Z')
    const second = await get('?period=day')
    assert.strictEqual(second.data.data.meta.total, 32)
  })

  it('returns at most eight unique title suggestions with their source', async () => {
    const response = await get('/suggestions?q=climate')
    const { records, meta } = response.data.data
    assert.strictEqual(records.length, 8)
    assert.strictEqual(meta.total, 30)
    assert.strictEqual(new Set(records.map(record => record.query)).size, 8)
    assert(records.every(record => record.query.includes('climate')))
    assert.strictEqual(meta.demo, true)
    assert.strictEqual(meta.source, 'article-titles')
  })

  it('does not suggest below three Unicode code points or leak hidden titles', async () => {
    const short = await get('/suggestions?q=cl')
    assert.deepStrictEqual(short.data.data.records, [])
    for (const q of ['draft', 'future']) {
      const response = await get(`/suggestions?q=${q}`)
      assert.strictEqual(response.data.data.meta.total, 0)
    }
  })

  it('provides explicitly demo popular queries without fake usage counts', async () => {
    const response = await get('/popular')
    const { records, meta } = response.data.data
    assert(records.length > 0)
    assert(
      records.every(
        record => typeof record.query === 'string' && record.count === undefined
      )
    )
    assert.strictEqual(meta.source, 'demo-fixture')
    assert.strictEqual(meta.demo, true)
  })

  it('provides category and type dictionaries including zero-count types', async () => {
    const response = await get('/filters')
    const { categories, types, meta } = response.data.data
    assert.strictEqual(
      categories.find(value => value.id === 'politics').count,
      32
    )
    assert.strictEqual(types.find(value => value.id === 'photo').count, 1)
    assert.strictEqual(types.find(value => value.id === 'infographic').count, 0)
    assert.strictEqual(meta.total, 32)
  })

  it('searches authors and tags by name or exact ID with bounded results', async () => {
    const authors = await get('/authors?q=Name%20common')
    assert.strictEqual(authors.data.data.records.length, 1)
    assert.strictEqual(authors.data.data.records[0].id, 'common')
    const tags = await get('/tags?q=t-00')
    assert.strictEqual(tags.data.data.records.length, 1)
    assert.strictEqual(tags.data.data.records[0].id, 't-00')
    const all = await get('/authors')
    assert.strictEqual(all.data.data.records.length, 20)
    assert.strictEqual(all.data.data.meta.total, 33)
    assert.strictEqual(all.data.data.meta.limit, 20)
  })

  it('keeps lookups independent from article full-text criteria', async () => {
    const response = await get('/tags?q=Name%20t-00&category=unknown')
    assert.strictEqual(response.data.data.records[0].id, 't-00')
  })

  it('returns JSON 414 instead of silently executing an overlong search', async () => {
    const response = await get('?q=' + 'x'.repeat(SEARCH_URL_MAX_LENGTH))
    assert.strictEqual(response.status, 414)
    assert.strictEqual(response.data.error.code, 'SEARCH_QUERY_TOO_LONG')
  })

  it('returns JSON 404 for unknown endpoints and unsupported write methods', async () => {
    const missing = await get('/missing')
    assert.strictEqual(missing.status, 404)
    assert.strictEqual(missing.data.error.code, 'SEARCH_ENDPOINT_NOT_FOUND')
    const write = await client.post(`${origin}/v2/search`, { q: 'private' })
    assert.strictEqual(write.status, 404)
  })

  it('returns a bounded JSON error without stack or internal details', async () => {
    clock = NaN
    const response = await get('')
    assert.strictEqual(response.status, 500)
    assert.strictEqual(response.data.status, 'error')
    assert.strictEqual(response.data.error.code, 'SEARCH_INTERNAL_ERROR')
    assert(!JSON.stringify(response.data).includes('Invalid search clock'))
  })

  it('works end to end with the browser/SSR API client for every method', async () => {
    const results = await api.search({ q: 'climate', page: 2 })
    assert.strictEqual(results.meta.page, 2)
    assert.strictEqual(results.records.length, 10)
    assert((await api.getSuggestions('climate')).records.length > 0)
    assert((await api.getPopular()).meta.demo)
    assert((await api.getFilters()).categories.length > 0)
    assert((await api.getAuthors('common')).records.length > 0)
    assert((await api.getTags('t-00')).records.length > 0)
  })

  it('serves the existing mock archive through the same router and client', async function() {
    this.timeout(10000)
    const app = Express()
    app.use('/v2/search', createMockSearchRouter({ now: () => NOW }))
    const archiveServer = http.createServer(app)
    await new Promise((resolve, reject) => {
      archiveServer.once('error', reject)
      archiveServer.listen(0, '127.0.0.1', resolve)
    })
    try {
      const archiveApi = createSearchApi({
        apiOrigin: `http://127.0.0.1:${archiveServer.address().port}`,
        httpClient: axios.create({ proxy: false }),
      })
      const all = await archiveApi.search({})
      assert(all.meta.total > 100)
      assert.strictEqual(all.records.length, 10)
      assert.strictEqual(all.meta.popularityAvailable, false)
      assert((await archiveApi.search({ q: '台灣' })).meta.total > 0)
      assert((await archiveApi.getFilters()).categories.length > 0)
      assert((await archiveApi.getAuthors('')).records.length > 0)
    } finally {
      await new Promise(resolve => archiveServer.close(resolve))
    }
  })

  it('does not rebuild the index for each request', async () => {
    const title = posts[0].title
    posts[0].title = 'mutated after indexing'
    try {
      const response = await get('?author=a-00')
      assert.strictEqual(response.data.data.records[0].title, title)
    } finally {
      posts[0].title = title
    }
  })
})
