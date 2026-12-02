import { parseSearchQuery } from '../utils/search-query'
import statusCodeConst from '../constants/status-code'

/**
 * Prefetch applied search criteria into the request-local Redux store before SSR.
 * The same parser and fetch/cache action are used on the client. Only public
 * results are loaded: no history writes, localStorage or browser globals.
 * An empty query/result is valid. Upstream failures are not page-not-found errors
 * and must use the existing SSR middleware's payload.error contract.
 *
 * @param {Object} props
 * @param {Object} [props.location] React Router location.
 * @param {Object} props.store Shared application Redux store with bound actions.
 * @returns {Promise<Object>} Search data, also available in store.search.cache.
 * @throws {Error} Error carrying payload.error for the SSR middleware.
 */
export default async function loadSearchPageData({ location, store }) {
  const params = parseSearchQuery(location && location.search)
  try {
    return await store.actions.fetchSearch(params)
  } catch (error) {
    // The generic SSR middleware redirects using payload.error.statusCode.
    // Even an upstream 404 means the API is unavailable, not that /search is missing.
    const failure = new Error('Failed to load search page data')
    failure.payload = {
      error: {
        statusCode: statusCodeConst.internalServerError,
        code:
          error && typeof error.code === 'string'
            ? error.code
            : 'SEARCH_SSR_LOAD_FAILED',
        message:
          error && typeof error.message === 'string'
            ? error.message
            : 'Search data could not be loaded',
        apiStatus:
          error && Number.isInteger(error.status) ? error.status : null,
      },
    }
    throw failure
  }
}
