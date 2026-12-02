import React, { useRef, useState } from 'react'
import PropTypes from 'prop-types'
import { styled } from 'styled-components'
import {
  colorBrand,
  colorGrayscale,
} from '@twreporter/core/lib/constants/color'
import { SEARCH_FILTER_MAX_VALUES } from '../../constants/search'
import VirtualizedOptions from './VirtualizedOptions'
import { FACET_LABELS, getFacetOptions } from './filter-options'

const Fieldset = styled.fieldset`
  margin: 0 0 24px;
  padding: 0;
  min-width: 0;
  border: 0;
  legend {
    margin-bottom: 10px;
    font-weight: bold;
  }
  input[type='search'] {
    box-sizing: border-box;
    width: 100%;
    padding: 8px;
    margin-bottom: 10px;
    border: 1px solid ${colorGrayscale.gray500};
    border-radius: 4px;
    font: inherit;
  }
  input:focus-visible {
    outline: 2px solid ${colorBrand.heavy};
    outline-offset: 2px;
  }
  p {
    font-size: 14px;
    line-height: 1.6;
  }
`
const Options = styled.div`
  max-height: 280px;
  overflow-y: auto;
  overflow-wrap: anywhere;
  label {
    display: flex;
    gap: 8px;
    align-items: baseline;
    padding: 6px 2px;
    cursor: pointer;
  }
  input {
    flex-shrink: 0;
    accent-color: ${colorBrand.heavy};
  }
  span {
    flex: 1;
  }
  small {
    white-space: nowrap;
    color: ${colorGrayscale.gray700};
  }
`

/** Client-side lookup within the complete facet list returned for this query. */
export default function FacetFilter({
  field,
  facets,
  selected,
  onChange,
  searchable = false,
}) {
  const [query, setQuery] = useState('')
  const list = useRef(null)
  const options = getFacetOptions(field, facets, selected)
  const needle = query.trim().toLowerCase()
  // Selected values remain visible/removable even while looking up other names.
  const visible = options.filter(
    option =>
      selected.includes(option.id) ||
      option.name.toLowerCase().includes(needle) ||
      option.id.toLowerCase().includes(needle)
  )
  const label = FACET_LABELS[field]
  const limited = selected.length >= SEARCH_FILTER_MAX_VALUES
  const toggle = id =>
    onChange(
      selected.includes(id)
        ? selected.filter(value => value !== id)
        : [...selected, id]
    )
  const disabled = option =>
    !selected.includes(option.id) && (option.count === 0 || limited)
  const navigateOptions = event => {
    if (event.altKey || event.ctrlKey || event.metaKey) return
    const row = event.target.closest('[data-virtual-index]')
    if (
      !row ||
      !['Tab', 'ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)
    )
      return
    const index = Number(row.getAttribute('data-virtual-index'))
    const backwards =
      event.key === 'ArrowUp' ||
      (event.key === 'Tab' && event.shiftKey) ||
      event.key === 'End'
    const step = backwards ? -1 : 1
    let next =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
        ? visible.length - 1
        : index + step
    while (next >= 0 && next < visible.length && disabled(visible[next]))
      next += step
    if (next >= 0 && next < visible.length) {
      event.preventDefault()
      list.current.focusIndex(next)
    } else if (event.key !== 'Tab') event.preventDefault()
  }
  return (
    <Fieldset>
      <legend>{label}</legend>
      {searchable ? (
        <input
          type="search"
          aria-label={`搜尋${label}選項`}
          placeholder={`搜尋${label}`}
          value={query}
          maxLength={100}
          onChange={event => setQuery(event.target.value)}
        />
      ) : null}
      {limited ? <p>每組最多選擇 {SEARCH_FILTER_MAX_VALUES} 項。</p> : null}
      <VirtualizedOptions
        ref={list}
        component={Options}
        items={visible}
        role="list"
        aria-label={`${label}選項`}
        onKeyDown={navigateOptions}
        renderItem={(option, index, rowProps) => (
          <div key={option.id} {...rowProps} role="listitem">
            <label>
              <input
                type="checkbox"
                name={field}
                value={option.id}
                checked={selected.includes(option.id)}
                disabled={disabled(option)}
                onChange={() => toggle(option.id)}
              />
              <span>{option.name}</span>
              {option.count !== null ? <small>（{option.count}）</small> : null}
            </label>
          </div>
        )}
      />
      {!visible.length ? (
        <p>
          {needle
            ? '沒有符合的選項。'
            : facets
            ? '目前沒有可用選項。'
            : '選項尚未載入。'}
        </p>
      ) : null}
    </Fieldset>
  )
}
FacetFilter.propTypes = {
  field: PropTypes.oneOf(Object.keys(FACET_LABELS)).isRequired,
  facets: PropTypes.object,
  selected: PropTypes.arrayOf(PropTypes.string).isRequired,
  onChange: PropTypes.func.isRequired,
  searchable: PropTypes.bool,
}
