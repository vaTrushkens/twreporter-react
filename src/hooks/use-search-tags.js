import { useEffect, useState } from 'react'
import axios from 'axios'
import { createSearchApi } from '../api/search'
import {
  SEARCH_LOOKUP_LIMIT,
  SEARCH_SUGGESTION_DELAY,
} from '../constants/search'
import { normalizeSearchParams } from '../utils/search-query'

/** Remote tag dictionary lookup, not result facets. Empty drafts use the current
 * facets in the component. A render key masks replies before effect cleanup;
 * cancellation plus an active guard also handles transports that ignore cancel.
 */
export default function useSearchTags(apiOrigin, draft, enabled) {
  const q = normalizeSearchParams({ q: draft }).q
  const key = JSON.stringify([apiOrigin, q])
  const [state, setState] = useState({ key: null, status: 'idle', records: [] })
  useEffect(() => {
    if (!enabled || !q || !apiOrigin) return undefined
    let active = true
    const source = axios.CancelToken.source()
    setState({ key, status: 'loading', records: [] })
    const timer = setTimeout(() => {
      let api
      try {
        api = createSearchApi({ apiOrigin })
      } catch (error) {
        if (active) setState({ key, status: 'failed', records: [] })
        return
      }
      api.getTags(q, { cancelToken: source.token }).then(
        data => {
          if (!active) return
          const seen = new Set()
          const records = data.records
            .filter(record => {
              if (seen.has(record.id)) return false
              seen.add(record.id)
              return true
            })
            .slice(0, SEARCH_LOOKUP_LIMIT)
          setState({ key, status: 'succeeded', records })
        },
        error => {
          if (active && !axios.isCancel(error))
            setState({ key, status: 'failed', records: [] })
        }
      )
    }, SEARCH_SUGGESTION_DELAY)
    return () => {
      active = false
      clearTimeout(timer)
      source.cancel('Tag lookup changed')
    }
  }, [apiOrigin, q, key, enabled])
  return enabled && q && apiOrigin && state.key === key
    ? state
    : { status: 'idle', records: [] }
}
