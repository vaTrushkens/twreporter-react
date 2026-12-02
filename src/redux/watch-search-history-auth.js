import {
  getSearchHistoryScope,
  saveSearchHistory,
} from '../utils/search-history'
import { resetSearchHistory } from './search-history'

/** Installed once on every browser page. Pending auth hides in-memory history
 * but retains the last confirmed identity for cleanup after logout/account switch.
 * The root reducer masks the branch atomically before any subscriber runs.
 */
export function watchSearchHistoryAuth(store, storage) {
  let observed = getSearchHistoryScope(store.getState().auth)
  let previous = observed
  return store.subscribe(() => {
    const next = getSearchHistoryScope(store.getState().auth)
    if (next === observed) return
    const oldAccount = previous
    observed = next
    if (next) previous = next
    // Update tracking before nested dispatch/storage adapters: no recursion.
    const history = store.getState().searchHistory
    if (history && history.scope !== next) store.dispatch(resetSearchHistory())
    if (
      next &&
      oldAccount &&
      oldAccount !== next &&
      oldAccount.startsWith('user:')
    )
      saveSearchHistory(oldAccount, [], storage)
  })
}
