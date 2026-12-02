import React, { useEffect, useRef } from 'react'
import PropTypes from 'prop-types'
import { styled } from 'styled-components'
import {
  colorBrand,
  colorGrayscale,
  colorSupportive,
} from '@twreporter/core/lib/constants/color'
import LoadingSpinner from '../Spinner'
import SearchResultCard from './SearchResultCard'
import SearchPagination from './SearchPagination'
import { getSearchCacheKey } from '../../utils/search-query'

const Notice = styled.p`
  padding: 12px;
  background: ${colorSupportive.faded};
  line-height: 1.7;
  color: ${colorGrayscale.gray900};
`
const List = styled.ul`
  margin: 0;
  padding: 0;
  list-style: none;
`
const Loading = styled.div`
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 20px 0;
  img {
    width: 36px;
    height: 36px;
  }
`
const ErrorMessage = styled.div`
  padding: 16px;
  border: 1px solid ${colorBrand.heavy};
  margin: 20px 0;
  line-height: 1.7;
  button {
    padding: 8px 16px;
    border: 1px solid ${colorBrand.heavy};
    border-radius: 4px;
    background: ${colorGrayscale.white};
    color: ${colorBrand.heavy};
    font: inherit;
    cursor: pointer;
    &:focus-visible {
      outline: 2px solid ${colorBrand.heavy};
      outline-offset: 3px;
    }
  }
`

export default function SearchResults({ data, params, status, onRetry }) {
  const region = useRef(null)
  const pendingFocus = useRef(null)
  const key = getSearchCacheKey(params)
  const loading = status === 'loading' || (status === 'idle' && !data)
  const failed = status === 'failed'
  useEffect(() => {
    const pending = pendingFocus.current
    if (!pending) return
    if (pending.key !== key) {
      pendingFocus.current = null
      return
    }
    if (status !== 'succeeded' && status !== 'failed') return
    pendingFocus.current = null
    const element = region.current
    const document = element.ownerDocument
    // Do not steal focus if the reader moved to another control while waiting.
    if (
      document.activeElement !== document.body &&
      document.activeElement !== pending.source
    )
      return
    element.focus()
    if (typeof element.scrollIntoView === 'function')
      element.scrollIntoView({ block: 'start' })
  }, [key, status])
  return (
    <section
      ref={region}
      tabIndex={-1}
      aria-label="搜尋結果"
      aria-busy={loading}
    >
      {failed ? (
        <ErrorMessage role="alert">
          <p>
            搜尋暫時無法使用，請稍後重試。{data ? '以下為先前載入的結果。' : ''}
          </p>
          <button type="button" onClick={onRetry}>
            重新載入
          </button>
        </ErrorMessage>
      ) : null}
      {loading ? (
        <Loading role="status">
          <LoadingSpinner alt="" />
          {data ? '更新搜尋結果中…' : '搜尋中…'}
        </Loading>
      ) : null}
      {data ? (
        <>
          {data.meta.demo ? (
            <Notice>
              目前為示範搜尋資料，並非正式站的完整文章索引。閱讀時間為估計值。
            </Notice>
          ) : null}
          {params.sort === 'popular' && !data.meta.popularityAvailable ? (
            <Notice>目前資料未提供瀏覽次數，熱門排序暫無有效依據。</Notice>
          ) : null}
          <p role="status">
            {failed ? '先前' : ''}找到 {data.meta.total} 篇文章
          </p>
          {data.records.length ? (
            <List>
              {data.records.map(result => (
                <li key={result.id}>
                  <SearchResultCard result={result} />
                </li>
              ))}
            </List>
          ) : (
            <p>
              {data.meta.total > 0
                ? '此頁沒有結果，請回到第一頁。'
                : '找不到符合條件的文章，請嘗試其他關鍵字或調整篩選條件。'}
            </p>
          )}
          <SearchPagination
            params={params}
            totalPages={data.meta.totalPages}
            onNavigate={page => {
              pendingFocus.current = {
                key: getSearchCacheKey({ ...params, page }),
                source: region.current.ownerDocument.activeElement,
              }
            }}
          />
        </>
      ) : null}
    </section>
  )
}

SearchResults.propTypes = {
  data: PropTypes.object,
  params: PropTypes.object.isRequired,
  status: PropTypes.oneOf(['idle', 'loading', 'succeeded', 'failed'])
    .isRequired,
  onRetry: PropTypes.func.isRequired,
}
