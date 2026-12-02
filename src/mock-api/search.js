import Express from 'express'
import postsFixture from '../mock-data/posts.json'
import {
  SEARCH_CONTENT_TYPES,
  SEARCH_LOOKUP_LIMIT,
  SEARCH_SUGGESTION_LIMIT,
  SEARCH_SUGGESTION_MIN_LENGTH,
  SEARCH_URL_MAX_LENGTH,
} from '../constants/search'
import { createLocalSearchIndex, searchLocalIndex } from '../utils/local-search'
import { normalizeSearchParams, parseSearchQuery } from '../utils/search-query'

const compareIds = (a, b) => (a < b ? -1 : a > b ? 1 : 0)
// Examples only: these are not collected user queries or measured popularity.
const DEMO_POPULAR_QUERIES = ['台灣', '人權', '環境']
const meta = (total, extra = {}) => ({ total, demo: true, ...extra })

/**
 * Read-only mock API, mounted at /v2/search by testing-server only.
 * Builds its index once. now() is injectable; requests resolve relative dates and
 * visibility against one timestamp. Nothing is persisted or sent to another API.
 * Do not mount this router in the production Express application.
 *
 * @param {Object} [options]
 * @param {Object[]} [options.posts] Existing article fixtures.
 * @param {Function} [options.now=Date.now] Returns a finite epoch timestamp.
 * @returns {Function} Express router; construction does not open a listening port.
 */
export default function createMockSearchRouter({
  posts = postsFixture,
  now = Date.now,
} = {}) {
  const index = createLocalSearchIndex(posts)
  const router = Express.Router()

  router.use((req, res, next) => {
    res.set('Cache-Control', 'no-store')
    const questionMark = req.originalUrl.indexOf('?')
    const search = questionMark < 0 ? '' : req.originalUrl.slice(questionMark)
    if (search.length > SEARCH_URL_MAX_LENGTH) {
      return res.status(414).json({
        status: 'fail',
        error: {
          code: 'SEARCH_QUERY_TOO_LONG',
          message: 'Search URL is too long',
        },
      })
    }
    // Parse the raw query with the shared contract, not Express's query parser.
    res.locals.searchParams = parseSearchQuery(search)
    const timestamp = now()
    if (!Number.isFinite(timestamp))
      return next(new TypeError('Invalid search clock'))
    res.locals.searchNow = timestamp
    next()
  })

  const visibleDocuments = timestamp =>
    index.filter(
      document =>
        Number.isFinite(document.publishedAt) &&
        document.publishedAt <= timestamp
    )

  const facetValues = (documents, field) => {
    const counts = new Map()
    documents.forEach(document => {
      document[field].forEach(value => {
        const previous = counts.get(value.id)
        counts.set(value.id, {
          ...value,
          count: previous ? previous.count + 1 : 1,
        })
      })
    })
    return Array.from(counts.values()).sort(
      (a, b) => b.count - a.count || compareIds(a.id, b.id)
    )
  }

  router.get('/', (req, res) => {
    res.json({
      status: 'success',
      data: searchLocalIndex(index, res.locals.searchParams, {
        now: res.locals.searchNow,
      }),
    })
  })

  router.get('/suggestions', (req, res) => {
    const { q } = res.locals.searchParams
    const queries = new Set()
    if (Array.from(q).length >= SEARCH_SUGGESTION_MIN_LENGTH) {
      visibleDocuments(res.locals.searchNow).forEach(document => {
        // Suggestions are titles, clipped with the same query normalization as URL state.
        const query = normalizeSearchParams({ q: document.title }).q
        if (query.toLowerCase().includes(q.toLowerCase())) queries.add(query)
      })
    }
    const all = Array.from(queries).sort(compareIds)
    res.json({
      status: 'success',
      data: {
        records: all
          .slice(0, SEARCH_SUGGESTION_LIMIT)
          .map(query => ({ query })),
        meta: meta(all.length, {
          source: 'article-titles',
          minimumQueryLength: SEARCH_SUGGESTION_MIN_LENGTH,
        }),
      },
    })
  })

  router.get('/popular', (req, res) => {
    res.json({
      status: 'success',
      data: {
        records: DEMO_POPULAR_QUERIES.map(query => ({ query })),
        meta: meta(DEMO_POPULAR_QUERIES.length, { source: 'demo-fixture' }),
      },
    })
  })

  router.get('/filters', (req, res) => {
    const documents = visibleDocuments(res.locals.searchNow)
    const types = facetValues(documents, 'types')
    SEARCH_CONTENT_TYPES.forEach(id => {
      if (!types.some(type => type.id === id))
        types.push({ id, name: id, count: 0 })
    })
    res.json({
      status: 'success',
      data: {
        categories: facetValues(documents, 'categories'),
        types,
        meta: meta(documents.length),
      },
    })
  })
  ;['authors', 'tags'].forEach(field => {
    router.get(`/${field}`, (req, res) => {
      const { q } = res.locals.searchParams
      const values = facetValues(
        visibleDocuments(res.locals.searchNow),
        field
      ).filter(
        value =>
          value.name.toLowerCase().includes(q.toLowerCase()) || value.id === q
      )
      res.json({
        status: 'success',
        data: {
          records: values.slice(0, SEARCH_LOOKUP_LIMIT),
          meta: meta(values.length, { limit: SEARCH_LOOKUP_LIMIT }),
        },
      })
    })
  })

  router.use((req, res) => {
    res.status(404).json({
      status: 'fail',
      error: {
        code: 'SEARCH_ENDPOINT_NOT_FOUND',
        message: 'Unknown search endpoint',
      },
    })
  })

  // Keep mock API failures JSON instead of redirecting into the app's HTML pages.
  router.use((error, req, res, next) => {
    if (res.headersSent) return next(error)
    res.status(500).json({
      status: 'error',
      error: { code: 'SEARCH_INTERNAL_ERROR', message: 'Mock search failed' },
    })
  })
  return router
}
