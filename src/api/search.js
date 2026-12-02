import axios from 'axios'
import {
  SEARCH_API_PATH,
  SEARCH_API_TIMEOUT,
  SEARCH_CONTENT_TYPES,
  SEARCH_PAGE_SIZE,
} from '../constants/search'
import { serializeSearchQuery } from '../utils/search-query'

const isObject = value =>
  value !== null && typeof value === 'object' && !Array.isArray(value)
const isCount = value => Number.isSafeInteger(value) && value >= 0
const isEntity = value =>
  isObject(value) &&
  typeof value.id === 'string' &&
  value.id.length > 0 &&
  typeof value.name === 'string'
const isFacet = value => isEntity(value) && isCount(value.count)
const isList = (value, validate) =>
  Array.isArray(value) && value.every(validate)
const hasMeta = value =>
  isObject(value) && isObject(value.meta) && isCount(value.meta.total)
const isSegments = (segments, source) =>
  isList(
    segments,
    segment =>
      isObject(segment) &&
      typeof segment.text === 'string' &&
      typeof segment.match === 'boolean'
  ) && segments.map(segment => segment.text).join('') === source

function isCard(card) {
  return (
    isObject(card) &&
    typeof card.id === 'string' &&
    card.id.length > 0 &&
    typeof card.slug === 'string' &&
    card.slug.length > 0 &&
    ['title', 'subtitle', 'description', 'snippet', 'publishedDate'].every(
      field => typeof card[field] === 'string'
    ) &&
    Number.isFinite(Date.parse(card.publishedDate)) &&
    ['authors', 'categories', 'tags'].every(field =>
      isList(card[field], isEntity)
    ) &&
    SEARCH_CONTENT_TYPES.includes(card.type) &&
    (card.views === null || isCount(card.views)) &&
    isCount(card.readingMinutes) &&
    (card.image === null || isObject(card.image)) &&
    isObject(card.highlights) &&
    ['title', 'subtitle', 'description', 'snippet'].every(field =>
      isSegments(card.highlights[field], card[field])
    )
  )
}

function isSearchResult(value) {
  if (
    !hasMeta(value) ||
    !isList(value.records, isCard) ||
    !isObject(value.facets)
  )
    return false
  const { total, page, pageSize, totalPages } = value.meta
  return (
    Number.isSafeInteger(page) &&
    page > 0 &&
    pageSize === SEARCH_PAGE_SIZE &&
    totalPages === Math.ceil(total / SEARCH_PAGE_SIZE) &&
    value.records.length ===
      Math.max(
        0,
        Math.min(SEARCH_PAGE_SIZE, total - (page - 1) * SEARCH_PAGE_SIZE)
      ) &&
    ['categories', 'authors', 'tags', 'types'].every(field =>
      isList(value.facets[field], isFacet)
    )
  )
}

const isQueryList = value =>
  hasMeta(value) &&
  isList(
    value.records,
    item =>
      isObject(item) && typeof item.query === 'string' && item.query.length > 0
  ) &&
  value.meta.total >= value.records.length
const isFacetList = value =>
  hasMeta(value) &&
  isList(value.records, isFacet) &&
  value.meta.total >= value.records.length
const isFilters = value =>
  hasMeta(value) &&
  isList(value.categories, isFacet) &&
  isList(value.types, isFacet)

export class SearchApiError extends Error {
  constructor(message, code, status = null) {
    super(message)
    this.name = 'SearchApiError'
    this.code = code
    this.status = status
  }
}

function normalizeOrigin(apiOrigin) {
  let url
  try {
    url = new URL(apiOrigin)
  } catch (error) {
    throw new TypeError('Search API requires an absolute http(s) origin')
  }
  if (
    typeof apiOrigin !== 'string' ||
    !['http:', 'https:'].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.pathname !== '/' ||
    url.search ||
    url.hash
  ) {
    throw new TypeError(
      'Search API requires an http(s) origin without credentials, path, query or hash'
    )
  }
  return url.origin
}

/**
 * Public search client for browser and SSR. Pass state.origins.api explicitly;
 * this module never chooses an environment or falls back to local mock data.
 * No fixture/index code is imported into the browser's dependency graph.
 * Responses are validated before returning data; errors never become empty success.
 * Uses Axios 0.19 CancelToken (not AbortSignal), preserving cancellation errors.
 * Account history/authenticated requests belong to a separate future adapter.
 *
 * @param {Object} options
 * @param {string} options.apiOrigin API origin from the current Redux store.
 * @param {Object} [options.httpClient=axios] Axios-compatible HTTP client.
 * @returns {Object} Async methods returning unwrapped response data.
 */
export function createSearchApi({ apiOrigin, httpClient = axios } = {}) {
  const origin = normalizeOrigin(apiOrigin)
  if (!httpClient || typeof httpClient.get !== 'function')
    throw new TypeError('Search API requires an HTTP client')

  async function read(path, params, validate, { cancelToken } = {}) {
    const url = `${origin}${SEARCH_API_PATH}${path}${serializeSearchQuery(
      params
    )}`
    let response
    try {
      response = await httpClient.get(url, {
        timeout: SEARCH_API_TIMEOUT,
        withCredentials: false,
        cancelToken,
      })
    } catch (error) {
      if (axios.isCancel(error)) throw error
      const status = error.response ? error.response.status : null
      const payload = error.response && error.response.data
      const code = status
        ? 'SEARCH_HTTP_ERROR'
        : error.code === 'ECONNABORTED'
        ? 'SEARCH_TIMEOUT'
        : 'SEARCH_NETWORK_ERROR'
      const message =
        isObject(payload) &&
        isObject(payload.error) &&
        typeof payload.error.message === 'string'
          ? payload.error.message
          : 'Search request failed'
      throw new SearchApiError(message, code, status)
    }
    const envelope = response && response.data
    if (
      !isObject(envelope) ||
      envelope.status !== 'success' ||
      !validate(envelope.data)
    ) {
      throw new SearchApiError(
        'Invalid search API response',
        'SEARCH_INVALID_RESPONSE',
        response ? response.status : null
      )
    }
    return envelope.data
  }

  return {
    search: (params, options) => read('', params, isSearchResult, options),
    getSuggestions: (q, options) =>
      read('/suggestions', { q }, isQueryList, options),
    getPopular: options => read('/popular', {}, isQueryList, options),
    getFilters: options => read('/filters', {}, isFilters, options),
    getAuthors: (q, options) => read('/authors', { q }, isFacetList, options),
    getTags: (q, options) => read('/tags', { q }, isFacetList, options),
  }
}
