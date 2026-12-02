import React, { useEffect, useMemo, useState } from 'react'
import { useDispatch, useSelector } from 'react-redux'
import { useHistory, useLocation } from 'react-router-dom'
import { Helmet } from 'react-helmet-async'
import { styled } from 'styled-components'
import { colorGrayscale } from '@twreporter/core/lib/constants/color'
import mq from '../utils/media-query'
import siteMeta from '../constants/site-meta'
import {
  getSearchCacheKey,
  parseSearchQuery,
  serializeSearchQuery,
  updateSearchParams,
} from '../utils/search-query'
import {
  fetchSearch,
  selectSearchData,
  selectSearchState,
} from '../redux/search'
import SearchBox from '../components/search/SearchBox'
import SearchResults from '../components/search/SearchResults'
import SortDropdown from '../components/search/SortDropdown'
import FilterPanel from '../components/search/FilterPanel'
import ActiveFilters from '../components/search/ActiveFilters'
import SearchHistory from '../components/search/SearchHistory'
import useSearchHistory from '../hooks/use-search-history'
import { getSearchHistoryScope } from '../utils/search-history'

const Container = styled.main`
  max-width: 1130px;
  margin: 48px auto 80px;
  padding: 0 24px;
  color: ${colorGrayscale.gray900};
  h1 {
    margin: 0 0 24px;
    font-size: 30px;
  }
  ${mq.mobileOnly`
    margin-top: 24px;
    padding: 0 20px;
    h1 { font-size: 26px; }
  `}
`
const Layout = styled.div`
  display: grid;
  gap: 24px;
  align-items: start;
  ${mq.desktopAndAbove`
    grid-template-columns: 260px minmax(0, 1fr);
    gap: 32px;
  `}
`
const ResultColumn = styled.div`
  min-width: 0;
`
const Toolbar = styled.div`
  display: flex;
  justify-content: flex-end;
  margin: 24px 0 16px;
`

function Search() {
  const location = useLocation()
  const history = useHistory()
  const dispatch = useDispatch()
  const [queryVersion, setQueryVersion] = useState(0)
  const params = useMemo(() => parseSearchQuery(location.search), [
    location.search,
  ])
  const key = getSearchCacheKey(params)
  const apiOrigin = useSelector(state => state.origins.api)
  const historyScope = useSelector(state => getSearchHistoryScope(state.auth))
  const recent = useSearchHistory(historyScope)
  const search = useSelector(selectSearchState)
  // Select by URL, not just activeKey: back/forward must never show another query's cards.
  const data = useSelector(state => selectSearchData(state, params))
  const active = search.origin === apiOrigin && search.activeKey === key
  const status = active ? search.status : data ? 'succeeded' : 'idle'

  useEffect(() => {
    // Errors/cancellation are represented by Redux status; avoid unhandled rejections.
    dispatch(fetchSearch(params)).catch(() => {})
  }, [dispatch, params, apiOrigin])

  const navigate = updates => {
    const next = updateSearchParams(params, updates)
    const nextSearch = serializeSearchQuery(next)
    if (nextSearch !== location.search)
      history.push({ pathname: '/search', search: nextSearch })
  }
  const submitQuery = q => {
    // Selecting the current URL query from history must also replace an unsent draft.
    setQueryVersion(version => version + 1)
    recent.record(q)
    navigate({ q, page: 1 })
  }
  const retry = () => {
    dispatch(fetchSearch(params, { force: true })).catch(() => {})
  }
  const title = `${params.q ? `搜尋「${params.q}」` : '搜尋文章'}${
    siteMeta.name.separator
  }${siteMeta.name.full}`
  const canonical = `${siteMeta.urlOrigin}/search${serializeSearchQuery(
    params
  )}`

  return (
    <Container>
      <Helmet
        prioritizeSeoTags
        title={title}
        link={[{ rel: 'canonical', href: canonical }]}
        meta={[
          {
            name: 'description',
            content: params.q
              ? `搜尋報導者關於「${params.q}」的文章。`
              : siteMeta.desc,
          },
          { property: 'og:title', content: title },
          { property: 'og:url', content: canonical },
          { property: 'og:type', content: 'website' },
        ]}
      />
      <h1>搜尋文章</h1>
      <SearchBox
        value={params.q}
        onSearch={submitQuery}
        resetVersion={queryVersion}
        apiOrigin={apiOrigin}
      />
      <SearchHistory
        queries={recent.queries}
        available={recent.available}
        error={recent.error}
        onSelect={submitQuery}
        onRemove={recent.remove}
        onClear={recent.clear}
      />
      <ActiveFilters
        params={params}
        facets={data && data.facets}
        onChange={navigate}
        onClear={() =>
          navigate({
            categories: [],
            authors: [],
            tags: [],
            types: [],
            datePreset: '',
            from: '',
            to: '',
          })
        }
      />
      <Layout>
        <FilterPanel
          apiOrigin={apiOrigin}
          params={params}
          facets={data && data.facets}
          status={status}
          onChange={navigate}
        />
        <ResultColumn>
          <Toolbar>
            <SortDropdown
              value={params.sort}
              onChange={sort => navigate({ sort })}
              popularityAvailable={Boolean(
                data && data.meta.popularityAvailable
              )}
            />
          </Toolbar>
          <SearchResults
            data={data}
            params={params}
            status={status}
            onRetry={retry}
          />
        </ResultColumn>
      </Layout>
    </Container>
  )
}

export default Search
