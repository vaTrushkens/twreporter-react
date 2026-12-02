import { useEffect } from 'react'
import { useDispatch, useSelector } from 'react-redux'
import {
  clearSearchHistory,
  hydrateSearchHistory,
  recordSearchHistory,
  removeSearchHistory,
  selectSearchHistory,
} from '../redux/search-history'
import {
  getBrowserSearchStorage,
  getSearchHistoryKey,
} from '../utils/search-history'

/** Thin browser facade; Redux owns history, including storage-failure fallback.
 * URL visits and SSR only read public search data and never record queries.
 */
export default function useSearchHistory(scope) {
  const dispatch = useDispatch()
  const snapshot = useSelector(state => selectSearchHistory(state, scope))
  useEffect(() => {
    dispatch(hydrateSearchHistory(scope, { refreshAvailable: true }))
    const changed = event => {
      if (event.key !== null && event.key !== getSearchHistoryKey(scope)) return
      if (event.storageArea && event.storageArea !== getBrowserSearchStorage())
        return
      dispatch(hydrateSearchHistory(scope, { force: true }))
    }
    window.addEventListener('storage', changed)
    return () => window.removeEventListener('storage', changed)
  }, [dispatch, scope])
  return {
    ...snapshot,
    record: query => dispatch(recordSearchHistory(scope, query)),
    remove: query => dispatch(removeSearchHistory(scope, query)),
    clear: () => dispatch(clearSearchHistory(scope)),
  }
}
