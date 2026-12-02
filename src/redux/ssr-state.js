/** Public hydration snapshot. Do not mutate the live browser/request-local store
 * or serialize its private local-history branch into shared SSR HTML.
 */
export function getPublicReduxState(state) {
  const snapshot = { ...state }
  delete snapshot.searchHistory
  return snapshot
}
