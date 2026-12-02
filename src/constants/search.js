// These are search API values, not the article's existing `style` values.
export const SEARCH_CONTENT_TYPES = Object.freeze([
  'article',
  'photo',
  'infographic',
])

export const SEARCH_SORTS = Object.freeze([
  'relevance',
  'newest',
  'oldest',
  'popular',
  'reading-time-asc',
  'reading-time-desc',
])

export const SEARCH_DATE_PRESETS = Object.freeze([
  'day',
  'week',
  'month',
  'year',
])

export const SEARCH_PAGE_SIZE = 10
export const SEARCH_QUERY_MAX_LENGTH = 200
export const SEARCH_FILTER_MAX_VALUES = 20
export const SEARCH_FILTER_ID_MAX_LENGTH = 100
export const SEARCH_URL_MAX_LENGTH = 16384
export const SEARCH_API_PATH = '/v2/search'
export const SEARCH_API_TIMEOUT = 8000
export const SEARCH_SUGGESTION_MIN_LENGTH = 3
export const SEARCH_SUGGESTION_LIMIT = 8
export const SEARCH_SUGGESTION_DELAY = 300
export const SEARCH_HISTORY_LIMIT = 10
export const SEARCH_LOOKUP_LIMIT = 20
export const SEARCH_CACHE_TTL = 60 * 1000
export const SEARCH_CACHE_MAX_ENTRIES = 20
