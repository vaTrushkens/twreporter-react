import qs from 'qs'
import {
  SEARCH_CONTENT_TYPES,
  SEARCH_DATE_PRESETS,
  SEARCH_FILTER_ID_MAX_LENGTH,
  SEARCH_FILTER_MAX_VALUES,
  SEARCH_QUERY_MAX_LENGTH,
  SEARCH_SORTS,
  SEARCH_URL_MAX_LENGTH,
} from '../constants/search'

const scalar = value => {
  const first = Array.isArray(value) ? value[0] : value
  return typeof first === 'string' ? first : ''
}

const record = value =>
  value && typeof value === 'object' && !Array.isArray(value) ? value : {}

function normalizeQuery(value) {
  const text = Array.from(scalar(value), character => {
    const code = character.codePointAt(0)
    if (code <= 0x1f || code === 0x7f) return ' '
    // Old qs encoders corrupt lone surrogates; replace them before serialization.
    return code >= 0xd800 && code <= 0xdfff ? '�' : character
  })
    .join('')
    .trim()

  // Preserve spaces inside quoted phrases and never split a Unicode code point.
  return Array.from(text)
    .slice(0, SEARCH_QUERY_MAX_LENGTH)
    .join('')
    .trim()
}

function normalizeIds(value, allowedValues) {
  const values = Array.isArray(value) ? value : [value]
  const ids = values
    .filter(item => typeof item === 'string')
    .map(item => item.trim())
    .filter(
      item =>
        item.length <= SEARCH_FILTER_ID_MAX_LENGTH &&
        /^[\w-]+$/.test(item) &&
        (!allowedValues || allowedValues.includes(item))
    )
  // Facet selections are sets: their order must not create different cache keys.
  return Array.from(new Set(ids))
    .sort()
    .slice(0, SEARCH_FILTER_MAX_VALUES)
}

function normalizeDate(value) {
  const date = scalar(value)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return ''

  const [year, month, day] = date.split('-').map(Number)
  const isLeapYear = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0)
  const daysPerMonth = [
    31,
    isLeapYear ? 29 : 28,
    31,
    30,
    31,
    30,
    31,
    31,
    30,
    31,
    30,
    31,
  ]
  return year > 0 && day > 0 && day <= daysPerMonth[month - 1] ? date : ''
}

function normalizePage(value) {
  const pageValue = Array.isArray(value) ? value[0] : value
  const page =
    typeof pageValue === 'number' ||
    (typeof pageValue === 'string' && /^[1-9]\d*$/.test(pageValue))
      ? Number(pageValue)
      : 1
  return Number.isSafeInteger(page) && page > 0 ? page : 1
}

/**
 * @typedef {Object} SearchParams
 * @property {string} q Words and quoted phrases, without interpreting search syntax.
 * @property {string[]} categories Stable IDs, not display labels.
 * @property {string[]} authors Stable IDs, not display labels.
 * @property {string[]} tags Stable IDs, not display labels.
 * @property {string[]} types Search content types, not article styles.
 * @property {string} datePreset Relative period (day/week/month/year), or empty.
 * @property {string} from Inclusive calendar date, or empty.
 * @property {string} to Inclusive calendar date, or empty.
 * @property {string} sort Search sort identifier.
 * @property {number} page One-based page; page size is fixed at 10.
 */

/**
 * Normalize internal search state without accessing browser globals or the clock.
 * Relative periods stay relative; the API must resolve them in its chosen timezone.
 * A valid preset takes precedence over absolute dates. Reversed ranges are cleared.
 * Repeated scalar URL parameters use their first value; nested objects are ignored.
 *
 * @param {Object} [input] Partial internal state (plural facet property names).
 * @returns {SearchParams} Fresh, canonical state containing only supported fields.
 */
export function normalizeSearchParams(input) {
  const params = record(input)
  const preset = scalar(params.datePreset)
  const datePreset = SEARCH_DATE_PRESETS.includes(preset) ? preset : ''
  let from = datePreset ? '' : normalizeDate(params.from)
  let to = datePreset ? '' : normalizeDate(params.to)
  if (from && to && from > to) {
    from = ''
    to = ''
  }
  const sort = scalar(params.sort)

  return {
    q: normalizeQuery(params.q),
    categories: normalizeIds(params.categories),
    authors: normalizeIds(params.authors),
    tags: normalizeIds(params.tags),
    types: normalizeIds(params.types, SEARCH_CONTENT_TYPES),
    datePreset,
    from,
    to,
    sort: SEARCH_SORTS.includes(sort) ? sort : 'relevance',
    page: normalizePage(params.page),
  }
}

/**
 * Parse location.search on both client and server. Supports repeated parameters
 * and qs bracket arrays used by the existing Pagination component.
 * Oversized URLs are rejected as a whole rather than partially applying filters.
 *
 * @param {string} [search] Query string, with or without the leading question mark.
 * @returns {SearchParams}
 */
export function parseSearchQuery(search = '') {
  if (typeof search !== 'string' || search.length > SEARCH_URL_MAX_LENGTH) {
    return normalizeSearchParams()
  }
  const query = qs.parse(search, {
    ignoreQueryPrefix: true,
    depth: 1,
    arrayLimit: SEARCH_FILTER_MAX_VALUES,
    parameterLimit: 200,
    plainObjects: true,
  })

  return normalizeSearchParams({
    q: query.q,
    categories: query.category,
    authors: query.author,
    tags: query.tag,
    types: query.type,
    datePreset: query.period,
    from: query.from,
    to: query.to,
    sort: query.sort,
    page: query.page,
  })
}

/**
 * Serialize only search parameters, omitting defaults and using repeated facets.
 * Callers must preserve unrelated URL parameters separately if they need them.
 *
 * @param {Object} [input] Internal search state.
 * @returns {string} Canonical query string with '?' prefix, or '' for defaults.
 */
export function serializeSearchQuery(input) {
  const params = normalizeSearchParams(input)
  return qs.stringify(
    {
      q: params.q || undefined,
      category: params.categories,
      author: params.authors,
      tag: params.tags,
      type: params.types,
      period: params.datePreset || undefined,
      from: params.from || undefined,
      to: params.to || undefined,
      sort: params.sort === 'relevance' ? undefined : params.sort,
      page: params.page === 1 ? undefined : params.page,
    },
    { addQueryPrefix: true, arrayFormat: 'repeat' }
  )
}

/**
 * Cache identity includes page and all applied criteria, but no unknown URL fields.
 * Relative periods require a TTL in the cache; this key deliberately has no clock.
 */
export function getSearchCacheKey(input) {
  return `/search${serializeSearchQuery(input)}`
}

/**
 * Apply partial internal state. Criteria changes reset page even if a page is
 * supplied in the same update; equivalent facet ordering does not reset it.
 * To switch from a preset to absolute dates, pass datePreset: '' explicitly.
 *
 * @param {Object} current Current internal state.
 * @param {Object} updates Partial internal state; an empty array clears a facet.
 * @returns {SearchParams}
 */
export function updateSearchParams(current, updates) {
  const previous = normalizeSearchParams(current)
  const next = normalizeSearchParams({ ...previous, ...record(updates) })
  const previousCriteria = serializeSearchQuery({ ...previous, page: 1 })
  const nextCriteria = serializeSearchQuery({ ...next, page: 1 })
  return previousCriteria === nextCriteria ? next : { ...next, page: 1 }
}
