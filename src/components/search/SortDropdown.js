import React from 'react'
import PropTypes from 'prop-types'
import { styled } from 'styled-components'
import {
  colorBrand,
  colorGrayscale,
} from '@twreporter/core/lib/constants/color'
import { SEARCH_SORTS } from '../../constants/search'

const Label = styled.label`
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
  color: ${colorGrayscale.gray800};
  select {
    max-width: 100%;
    padding: 8px;
    border: 1px solid ${colorGrayscale.gray500};
    border-radius: 4px;
    background: ${colorGrayscale.white};
    font: inherit;
    color: inherit;
    &:focus-visible {
      outline: 2px solid ${colorBrand.heavy};
    }
  }
`
const LABELS = {
  relevance: '依相關性',
  newest: '日期：新到舊',
  oldest: '日期：舊到新',
  popular: '依熱門程度',
  'reading-time-asc': '閱讀時間：短到長',
  'reading-time-desc': '閱讀時間：長到短',
}

export default function SortDropdown({
  value,
  onChange,
  popularityAvailable = false,
}) {
  return (
    <Label>
      排序方式
      <select
        name="sort"
        value={value}
        onChange={event => onChange(event.target.value)}
      >
        {SEARCH_SORTS.map(sort => (
          <option
            key={sort}
            value={sort}
            disabled={sort === 'popular' && !popularityAvailable}
          >
            {LABELS[sort]}
            {sort === 'popular' && !popularityAvailable
              ? '（無瀏覽數資料）'
              : ''}
          </option>
        ))}
      </select>
    </Label>
  )
}

SortDropdown.propTypes = {
  value: PropTypes.string.isRequired,
  onChange: PropTypes.func.isRequired,
  popularityAvailable: PropTypes.bool,
}
