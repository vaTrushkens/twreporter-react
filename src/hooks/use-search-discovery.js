import { useEffect, useState } from 'react'
import axios from 'axios'
import { createSearchApi } from '../api/search'
import {
  SEARCH_SUGGESTION_DELAY,
  SEARCH_SUGGESTION_LIMIT,
  SEARCH_SUGGESTION_MIN_LENGTH,
} from '../constants/search'
import { normalizeSearchParams } from '../utils/search-query'

/** Discovery is client-only and separate from results/cache. Cleanup cancels both
 * debounce and transport; the active flag also rejects transports ignoring cancel.
 * The render key masks old options before effect cleanup (query/origin/IME/blur).
 */
export default function useSearchDiscovery(apiOrigin, draft, enabled) {
  const q = normalizeSearchParams({ q: draft }).q
  const mode = !q
    ? 'popular'
    : Array.from(q).length >= SEARCH_SUGGESTION_MIN_LENGTH
    ? 'suggestions'
    : null
  const key = JSON.stringify([apiOrigin, mode, q])
  const [state, setState] = useState({
    key: null,
    status: 'idle',
    queries: [],
    demo: false,
  })
  useEffect(() => {
    if (!enabled || !mode || !apiOrigin) return undefined
    let active = true
    const source = axios.CancelToken.source()
    setState({ key, status: 'loading', queries: [], demo: false })
    const timer = setTimeout(
      () => {
        let api
        try {
          api = createSearchApi({ apiOrigin })
        } catch (error) {
          if (active)
            setState({ key, status: 'failed', queries: [], demo: false })
          return
        }
        const request =
          mode === 'popular'
            ? api.getPopular({ cancelToken: source.token })
            : api.getSuggestions(q, { cancelToken: source.token })
        request
          .then(data => {
            if (!active) return
            const seen = new Set()
            const queries = []
            for (const record of data.records) {
              const query = normalizeSearchParams({ q: record.query }).q
              if (!query || seen.has(query.toLowerCase())) continue
              seen.add(query.toLowerCase())
              queries.push(query)
              if (queries.length === SEARCH_SUGGESTION_LIMIT) break
            }
            setState({
              key,
              status: 'succeeded',
              queries,
              demo: Boolean(
                data.meta.demo || data.meta.source === 'demo-fixture'
              ),
            })
          })
          .catch(error => {
            if (active && !axios.isCancel(error))
              setState({ key, status: 'failed', queries: [], demo: false })
          })
      },
      mode === 'suggestions' ? SEARCH_SUGGESTION_DELAY : 0
    )
    return () => {
      active = false
      clearTimeout(timer)
      source.cancel('Search discovery changed')
    }
  }, [apiOrigin, q, mode, key, enabled])
  return enabled && mode && apiOrigin && state.key === key
    ? { ...state, mode }
    : { status: 'idle', queries: [], demo: false, mode }
}
