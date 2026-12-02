import React from 'react'
import PropTypes from 'prop-types'
import { styled } from 'styled-components'
import {
  colorBrand,
  colorGrayscale,
} from '@twreporter/core/lib/constants/color'

import useSearchDisclosure from '../../hooks/use-search-disclosure'

const Section = styled.details`
  margin-top: 20px;
  summary {
    font-size: 18px;
    font-weight: bold;
    cursor: pointer;
  }
  summary:focus-visible {
    outline: 2px solid ${colorBrand.heavy};
    outline-offset: 3px;
  }
  p {
    font-size: 14px;
    line-height: 1.6;
  }
  ul {
    list-style: none;
    padding: 0;
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }
  li {
    display: flex;
    max-width: 100%;
  }
  button {
    padding: 6px 10px;
    border: 1px solid ${colorGrayscale.gray500};
    border-radius: 4px;
    color: ${colorBrand.heavy};
    background: ${colorGrayscale.white};
    font: inherit;
    cursor: pointer;
    overflow-wrap: anywhere;
    min-width: 0;
    text-align: left;
  }
  button:focus-visible {
    outline: 2px solid ${colorBrand.heavy};
    outline-offset: 2px;
  }
`

export default function SearchHistory({
  queries,
  available,
  error = '',
  onSelect,
  onRemove,
  onClear,
}) {
  const visible = Boolean(queries.length || error)
  const disclosure = useSearchDisclosure(visible, Boolean(error))
  if (!visible) return null
  return (
    <Section ref={disclosure} open aria-label="近期搜尋">
      <summary>近期搜尋（{queries.length}）</summary>
      {error ? <p role="alert">{error}</p> : null}
      <p>
        {available
          ? '僅儲存在此瀏覽器，不會同步至帳號伺服器。'
          : error
          ? '目前僅隱藏本次瀏覽中的紀錄；請允許瀏覽器儲存空間後重試刪除。'
          : '瀏覽器儲存空間無法使用；紀錄僅保留於本次瀏覽，重新整理後不會保存。'}
      </p>
      <ul>
        {queries.map(query => (
          <li key={query}>
            <button type="button" onClick={() => onSelect(query)}>
              {query}
            </button>
            <button
              type="button"
              aria-label={`刪除搜尋紀錄：${query}`}
              onClick={() => onRemove(query)}
            >
              ×
            </button>
          </li>
        ))}
      </ul>
      <button type="button" onClick={onClear}>
        清除搜尋紀錄
      </button>
    </Section>
  )
}
SearchHistory.propTypes = {
  queries: PropTypes.arrayOf(PropTypes.string).isRequired,
  error: PropTypes.string,
  available: PropTypes.bool.isRequired,
  onSelect: PropTypes.func.isRequired,
  onRemove: PropTypes.func.isRequired,
  onClear: PropTypes.func.isRequired,
}
