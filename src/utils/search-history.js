import {
  SEARCH_HISTORY_LIMIT,
  SEARCH_QUERY_MAX_LENGTH,
} from '../constants/search'
import { normalizeSearchParams } from './search-query'

const PREFIX = 'twreporter.search-history.v1:'

/** Never use tokens, names or email addresses as storage keys. A pending/missing
 * authenticated identity disables history instead of falling back to guest data.
 */
export function getSearchHistoryScope(auth = {}) {
  if (auth.isRequesting) return null
  if (!auth.isAuthed) return 'guest'
  const id = auth.userInfo && auth.userInfo.user_id
  if (typeof id === 'number' && (!Number.isSafeInteger(id) || id < 0))
    return null
  if (
    (typeof id !== 'string' && typeof id !== 'number') ||
    !/^[\w-]{1,100}$/.test(String(id))
  )
    return null
  return `user:${String(id)}`
}

export const getSearchHistoryKey = scope =>
  typeof scope === 'string' &&
  (scope === 'guest' || /^user:[\w-]{1,100}$/.test(scope))
    ? PREFIX + scope
    : null

export function normalizeSearchHistory(input) {
  if (!Array.isArray(input)) return []
  const seen = new Set()
  const queries = []
  for (const value of input) {
    if (
      typeof value !== 'string' ||
      Array.from(value).length > SEARCH_QUERY_MAX_LENGTH
    )
      continue
    const query = normalizeSearchParams({ q: value }).q
    const key = query.toLowerCase()
    if (!query || seen.has(key)) continue
    seen.add(key)
    queries.push(query)
    if (queries.length === SEARCH_HISTORY_LIMIT) break
  }
  return queries
}

export function getBrowserSearchStorage() {
  try {
    return typeof window === 'undefined' ? null : window.localStorage
  } catch (error) {
    return null
  }
}

/** Read only when called by client code; importing this module is SSR-safe. */
export function loadSearchHistory(scope, storage = getBrowserSearchStorage()) {
  const key = getSearchHistoryKey(scope)
  if (!key || !storage) return { queries: [], available: false }
  try {
    const raw = storage.getItem(key)
    if (!raw) return { queries: [], available: true }
    if (raw.length > 32768) return { queries: [], available: true }
    const parsed = JSON.parse(raw)
    return {
      queries:
        parsed && parsed.version === 1
          ? normalizeSearchHistory(parsed.queries)
          : [],
      available: true,
    }
  } catch (error) {
    // Malformed JSON is not a storage permission failure, but never show its data.
    return { queries: [], available: error instanceof SyntaxError }
  }
}

export function saveSearchHistory(
  scope,
  queries,
  storage = getBrowserSearchStorage()
) {
  const key = getSearchHistoryKey(scope)
  if (!key || !storage) return false
  try {
    const normalized = normalizeSearchHistory(queries)
    if (normalized.length)
      storage.setItem(key, JSON.stringify({ version: 1, queries: normalized }))
    else storage.removeItem(key)
    return true
  } catch (error) {
    return false
  }
}

/** Installed once in the browser entrypoint, not only while /search is mounted.
 * Clear the previous account's persisted queries on observed logout/account switch.
 * Ignore transient auth loading and never copy guest history into an account.
 * This is local privacy hygiene, not server authorization or encrypted storage.
 */
export function watchSearchHistoryAuth(store, storage) {
  let previous = getSearchHistoryScope(store.getState().auth)
  return store.subscribe(() => {
    const next = getSearchHistoryScope(store.getState().auth)
    if (!next) return
    if (previous && previous !== next && previous.startsWith('user:'))
      saveSearchHistory(previous, [], storage)
    previous = next
  })
}
