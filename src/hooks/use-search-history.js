import { useEffect, useRef, useState } from 'react'
import {
  getBrowserSearchStorage,
  getSearchHistoryKey,
  loadSearchHistory,
  normalizeSearchHistory,
  saveSearchHistory,
} from '../utils/search-history'

/** Browser-only, account-scoped local history. URL visits/SSR never record queries. */
export default function useSearchHistory(scope) {
  const current = useRef({
    scope: null,
    queries: [],
    available: false,
    error: '',
  })
  const [snapshot, setSnapshot] = useState(current.current)
  useEffect(() => {
    const storage = getBrowserSearchStorage()
    const refresh = () => {
      const next = { scope, ...loadSearchHistory(scope, storage), error: '' }
      current.current = next
      setSnapshot(next)
    }
    refresh()
    const changed = event => {
      if (event.key === null || event.key === getSearchHistoryKey(scope))
        refresh()
    }
    window.addEventListener('storage', changed)
    return () => window.removeEventListener('storage', changed)
  }, [scope])

  const update = (queries, removing = false) => {
    if (!scope) return
    const available = saveSearchHistory(scope, queries)
    const next = {
      scope,
      queries: normalizeSearchHistory(queries),
      available,
      error:
        removing && !available
          ? '無法刪除瀏覽器中的紀錄；重新整理後可能仍會出現先前紀錄。'
          : '',
    }
    current.current = next
    setSnapshot(next)
  }
  const record = query => {
    const normalized = normalizeSearchHistory([query])
    if (!normalized.length || !scope) return
    const previous =
      current.current.scope === scope
        ? current.current.queries
        : loadSearchHistory(scope).queries
    update([...normalized, ...previous])
  }
  // Mask another identity synchronously, before effects have had time to run.
  const visible =
    snapshot.scope === scope && scope
      ? snapshot
      : { queries: [], available: false, error: '' }
  return {
    ...visible,
    record,
    remove: query =>
      update(visible.queries.filter(value => value !== query), true),
    clear: () => update([], true),
  }
}
