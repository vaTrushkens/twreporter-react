import { SEARCH_CONTENT_TYPES, SEARCH_PAGE_SIZE } from '../constants/search'
import { normalizeSearchParams } from './search-query'
import {
  estimateReadingMinutes,
  extractArticleText,
  extractHtmlText,
} from './search-content'

const DAY_MS = 24 * 60 * 60 * 1000
const TAIPEI_OFFSET = 8 * 60 * 60 * 1000
const FACET_FIELDS = ['categories', 'authors', 'tags', 'types']
const text = value => (typeof value === 'string' ? value : '')
const compareIds = (a, b) => (a < b ? -1 : a > b ? 1 : 0)
const escapeRegex = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

function entities(values) {
  const result = new Map()
  if (Array.isArray(values)) {
    values.forEach(value => {
      if (
        value &&
        typeof value.id === 'string' &&
        value.id &&
        !result.has(value.id)
      ) {
        result.set(value.id, {
          id: value.id,
          name: text(value.name) || value.id,
        })
      }
    })
  }
  return Array.from(result.values()).sort((a, b) => compareIds(a.id, b.id))
}

function contentType(post) {
  if (SEARCH_CONTENT_TYPES.includes(post.search_type)) return post.search_type
  if (post.style === 'article:v2:photo') return 'photo'
  // Interactive is not synonymous with infographic; explicit metadata is needed.
  return 'article'
}

/**
 * Prepare a small in-memory demo index once, outside the request handler.
 * Only published posts with unique nonempty IDs/slugs are included (first wins).
 * Categories come from category_set; legacy categories are a fallback. Authors
 * are writers only. Views are optional `view_count` demo input, never invented.
 * This linear index is not a production Chinese tokenizer or search engine.
 *
 * @param {Object[]} posts Existing snake_case article fixtures.
 * @returns {Object[]} New documents; never mutate these or the source fixtures.
 */
export function createLocalSearchIndex(posts) {
  const seen = new Set()
  return (Array.isArray(posts) ? posts : []).reduce((index, post) => {
    if (
      !post ||
      post.state !== 'published' ||
      !text(post.id) ||
      !text(post.slug) ||
      seen.has(post.id)
    ) {
      return index
    }
    seen.add(post.id)
    const body = extractArticleText(post.content)
    const brief = extractArticleText(post.brief)
    const categories = entities(
      (Array.isArray(post.category_set) ? post.category_set : []).map(
        entry => entry && entry.category
      )
    )
    const views =
      Number.isSafeInteger(post.view_count) && post.view_count >= 0
        ? post.view_count
        : null
    index.push({
      id: post.id,
      slug: post.slug,
      title: extractHtmlText(post.title),
      subtitle: extractHtmlText(post.subtitle),
      description: extractHtmlText(post.og_description) || brief,
      body: [brief, body].filter(Boolean).join(' '),
      publishedDate: text(post.published_date),
      publishedAt: Date.parse(post.published_date),
      categories: categories.length ? categories : entities(post.categories),
      authors: entities(post.writers),
      tags: entities(post.tags),
      types: [{ id: contentType(post), name: contentType(post) }],
      image: post.hero_image || post.og_image || null,
      views,
      readingMinutes: estimateReadingMinutes(
        [brief, body].filter(Boolean).join(' ')
      ),
    })
    return index
  }, [])
}

function termsForQuery(q) {
  const matches = q.match(/"[^"]*"|[^"\s]+/g) || []
  return Array.from(
    new Set(
      matches
        .map(term =>
          term
            .replace(/^"|"$/g, '')
            .replace(/\s+/g, ' ')
            .trim()
            .toLowerCase()
        )
        .filter(Boolean)
    )
  )
}

function countMatches(value, term) {
  const regex = new RegExp(escapeRegex(term), 'giu')
  let count = 0
  // Cap repetition so a long body cannot outrank a title by keyword stuffing.
  while (count < 5 && regex.exec(value)) count++
  return count
}

function relevance(document, terms) {
  let score = 0
  for (const term of terms) {
    const matches =
      countMatches(document.title, term) * 8 +
      countMatches(document.subtitle, term) * 4 +
      countMatches(document.description, term) * 2 +
      countMatches(document.body, term)
    if (!matches) return null
    score += matches
  }
  return score
}

function dateStart(date) {
  // Explicit offset avoids dependence on the host/container timezone.
  return Date.parse(`${date}T00:00:00+08:00`)
}

function dateBounds(params, now) {
  if (!params.datePreset) {
    return {
      from: params.from ? dateStart(params.from) : -Infinity,
      to: params.to ? dateStart(params.to) + DAY_MS : Infinity,
    }
  }
  if (!Number.isFinite(now))
    throw new TypeError('Search now must be a finite timestamp')
  const localNow = new Date(now + TAIPEI_OFFSET)
  const end = new Date(localNow)
  end.setUTCHours(0, 0, 0, 0)
  const start = new Date(end)
  if (params.datePreset === 'week') start.setUTCDate(start.getUTCDate() - 6)
  if (params.datePreset === 'month' || params.datePreset === 'year') {
    // Subtract calendar months/years, clamping leap days and end-of-month dates.
    const day = start.getUTCDate()
    start.setUTCDate(1)
    if (params.datePreset === 'month')
      start.setUTCMonth(start.getUTCMonth() - 1)
    else start.setUTCFullYear(start.getUTCFullYear() - 1)
    const lastDay = new Date(start.getTime())
    lastDay.setUTCMonth(lastDay.getUTCMonth() + 1, 0)
    start.setUTCDate(Math.min(day, lastDay.getUTCDate()))
  }
  return { from: start.getTime() - TAIPEI_OFFSET, to: now + 1 }
}

function matchesFilters(document, params, ignoredField) {
  return FACET_FIELDS.every(
    field =>
      field === ignoredField ||
      !params[field].length ||
      document[field].some(value => params[field].includes(value.id))
  )
}

function facetsFor(matches, params) {
  const facets = {}
  FACET_FIELDS.forEach(field => {
    const counts = new Map()
    matches.forEach(({ document }) => {
      if (!matchesFilters(document, params, field)) return
      document[field].forEach(value => {
        const current = counts.get(value.id)
        counts.set(value.id, {
          ...value,
          count: current ? current.count + 1 : 1,
        })
      })
    })
    // Keep selected zero-count values removable even when other filters exclude them.
    params[field].forEach(id => {
      if (!counts.has(id)) counts.set(id, { id, name: id, count: 0 })
    })
    facets[field] = Array.from(counts.values()).sort(
      (a, b) => b.count - a.count || compareIds(a.id, b.id)
    )
  })
  return facets
}

function compareOptionalNumbers(a, b, ascending) {
  const validA = Number.isFinite(a)
  const validB = Number.isFinite(b)
  if (validA !== validB) return validA ? -1 : 1
  return validA ? (ascending ? a - b : b - a) : 0
}

function compareResults(a, b, sort) {
  const left = a.document
  const right = b.document
  let primary = 0
  if (sort === 'relevance') primary = b.score - a.score
  if (sort === 'newest' || sort === 'oldest') {
    primary = compareOptionalNumbers(
      left.publishedAt,
      right.publishedAt,
      sort === 'oldest'
    )
  }
  if (sort === 'popular')
    primary = compareOptionalNumbers(left.views, right.views, false)
  if (sort.startsWith('reading-time')) {
    primary = compareOptionalNumbers(
      left.readingMinutes,
      right.readingMinutes,
      sort === 'reading-time-asc'
    )
  }
  return (
    primary ||
    compareOptionalNumbers(left.publishedAt, right.publishedAt, false) ||
    compareIds(left.id, right.id)
  )
}

/** Plain text highlight segments, never HTML. Offsets use JS string indices. */
export function highlightSearchText(value, query) {
  const source = text(value)
  const terms = termsForQuery(normalizeSearchParams({ q: query }).q)
  if (!terms.length) return [{ text: source, match: false }]
  const ranges = []
  terms.forEach(term => {
    const regex = new RegExp(escapeRegex(term), 'giu')
    let match
    while ((match = regex.exec(source)))
      ranges.push([match.index, match.index + match[0].length])
  })
  ranges.sort((a, b) => a[0] - b[0] || b[1] - a[1])
  const merged = []
  ranges.forEach(range => {
    const last = merged[merged.length - 1]
    if (last && range[0] <= last[1]) last[1] = Math.max(last[1], range[1])
    else merged.push([...range])
  })
  const segments = []
  let offset = 0
  merged.forEach(([start, end]) => {
    if (start > offset)
      segments.push({ text: source.slice(offset, start), match: false })
    segments.push({ text: source.slice(start, end), match: true })
    offset = end
  })
  if (offset < source.length || !segments.length)
    segments.push({ text: source.slice(offset), match: false })
  return segments
}

function snippetFor(document, terms) {
  const bodyMatches = terms.some(term =>
    new RegExp(escapeRegex(term), 'iu').test(document.body)
  )
  const source =
    terms.length && !bodyMatches
      ? document.description || document.body
      : document.body || document.description
  const matches = terms
    .map(term => new RegExp(escapeRegex(term), 'iu').exec(source))
    .filter(Boolean)
    .sort((a, b) => a.index - b.index || b[0].length - a[0].length)
  const characters = Array.from(source)
  const first = matches[0]
  const matchStart = first ? Array.from(source.slice(0, first.index)).length : 0
  // Reserve room for the entire first term/phrase, including a 200-character query.
  const context = first ? Math.min(60, 220 - Array.from(first[0]).length) : 0
  const start = Math.max(0, matchStart - context)
  const snippet = characters.slice(start, start + 220).join('')
  return `${start ? '…' : ''}${snippet}${
    start + 220 < characters.length ? '…' : ''
  }`
}

/**
 * Search a prepared demo index. All terms/phrases must match, case-insensitively,
 * within title/subtitle/description/body; substring matching is intentional for
 * Chinese fixtures (no stemming, typo tolerance or script conversion).
 * Groups combine with AND, values within each group with OR, including tags.
 * Facets ignore their own group's selection and are computed before pagination.
 * Presets include today to now in Taipei; week includes the previous 6 days,
 * month/year start on the clamped corresponding calendar date. Absolute ranges
 * include both dates. Future dated posts and invalid publication dates are hidden.
 *
 * @param {Object[]} index Output of createLocalSearchIndex.
 * @param {Object} input Internal SearchParams (not a raw query string).
 * @param {Object} [options]
 * @param {number} [options.now=Date.now()] Timestamp, injectable for deterministic tests.
 * @returns {Object} Results, exact total, facets and demo capability metadata.
 */
export function searchLocalIndex(index, input, { now = Date.now() } = {}) {
  if (!Number.isFinite(now))
    throw new TypeError('Search now must be a finite timestamp')
  const params = normalizeSearchParams(input)
  const terms = termsForQuery(params.q)
  const bounds = dateBounds(params, now)
  const candidates = index.reduce((matches, document) => {
    if (
      !Number.isFinite(document.publishedAt) ||
      document.publishedAt > now ||
      document.publishedAt < bounds.from ||
      document.publishedAt >= bounds.to
    )
      return matches
    const score = relevance(document, terms)
    if (score !== null) matches.push({ document, score })
    return matches
  }, [])
  const filtered = candidates.filter(({ document }) =>
    matchesFilters(document, params)
  )
  filtered.sort((a, b) => compareResults(a, b, params.sort))
  const offset = (params.page - 1) * SEARCH_PAGE_SIZE
  const records = filtered
    .slice(offset, offset + SEARCH_PAGE_SIZE)
    .map(({ document }) => {
      const snippet = snippetFor(document, terms)
      return {
        id: document.id,
        slug: document.slug,
        title: document.title,
        subtitle: document.subtitle,
        description: document.description,
        snippet,
        publishedDate: document.publishedDate,
        authors: document.authors.map(author => ({ ...author })),
        categories: document.categories.map(category => ({ ...category })),
        tags: document.tags.map(tag => ({ ...tag })),
        type: document.types[0].id,
        image: document.image
          ? JSON.parse(JSON.stringify(document.image))
          : null,
        views: document.views,
        readingMinutes: document.readingMinutes,
        highlights: {
          title: highlightSearchText(document.title, params.q),
          subtitle: highlightSearchText(document.subtitle, params.q),
          description: highlightSearchText(document.description, params.q),
          snippet: highlightSearchText(snippet, params.q),
        },
      }
    })
  return {
    records,
    meta: {
      total: filtered.length,
      page: params.page,
      pageSize: SEARCH_PAGE_SIZE,
      totalPages: Math.ceil(filtered.length / SEARCH_PAGE_SIZE),
      demo: true,
      popularityAvailable: candidates.some(
        ({ document }) => document.views !== null
      ),
      readingTimeEstimated: true,
      timezone: 'Asia/Taipei',
    },
    facets: facetsFor(candidates, params),
  }
}
