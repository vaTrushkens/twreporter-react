import React from 'react'
import PropTypes from 'prop-types'
import { styled } from 'styled-components'
import {
  colorBrand,
  colorGrayscale,
} from '@twreporter/core/lib/constants/color'
import { FACET_LABELS, getFacetOptions, PERIOD_LABELS } from './filter-options'

const Section = styled.section`
  margin: 20px 0;
  ul {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    list-style: none;
    padding: 0;
  }
  button {
    font: inherit;
    padding: 6px 10px;
    border: 1px solid ${colorGrayscale.gray500};
    border-radius: 4px;
    background: ${colorGrayscale.white};
    color: ${colorBrand.heavy};
    cursor: pointer;
    overflow-wrap: anywhere;
    text-align: left;
  }
  button:focus-visible {
    outline: 2px solid ${colorBrand.heavy};
    outline-offset: 2px;
  }
`

export default function ActiveFilters({ params, facets, onChange, onClear }) {
  const filters = []
  Object.keys(FACET_LABELS).forEach(field => {
    const options = getFacetOptions(field, facets, params[field])
    params[field].forEach(id => {
      const label = `${FACET_LABELS[field]}：${
        options.find(option => option.id === id).name
      }`
      filters.push({
        key: `${field}:${id}`,
        label,
        remove: () =>
          onChange({ [field]: params[field].filter(value => value !== id) }),
      })
    })
  })
  if (params.datePreset || params.from || params.to) {
    const range = params.datePreset
      ? PERIOD_LABELS[params.datePreset]
      : `${params.from || '不限'} 至 ${params.to || '不限'}`
    filters.push({
      key: 'date',
      label: `日期：${range}`,
      remove: () => onChange({ datePreset: '', from: '', to: '' }),
    })
  }
  if (!filters.length) return null
  return (
    <Section aria-label="已套用篩選">
      <ul>
        {filters.map(filter => (
          <li key={filter.key}>
            <button
              type="button"
              aria-label={`移除${filter.label}`}
              onClick={filter.remove}
            >
              {filter.label} <span aria-hidden="true">×</span>
            </button>
          </li>
        ))}
      </ul>
      <button type="button" onClick={onClear}>
        清除全部篩選
      </button>
    </Section>
  )
}
ActiveFilters.propTypes = {
  params: PropTypes.object.isRequired,
  facets: PropTypes.object,
  onChange: PropTypes.func.isRequired,
  onClear: PropTypes.func.isRequired,
}
