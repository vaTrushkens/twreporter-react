import React, { useEffect, useId, useRef, useState } from 'react'
import PropTypes from 'prop-types'
import { styled } from 'styled-components'
import {
  colorBrand,
  colorGrayscale,
} from '@twreporter/core/lib/constants/color'
import { SEARCH_FILTER_MAX_VALUES } from '../../constants/search'
import useSearchTags from '../../hooks/use-search-tags'
import { getFacetOptions } from './filter-options'

const Fieldset = styled.fieldset`
  margin: 0 0 24px;
  padding: 0;
  min-width: 0;
  border: 0;
  legend {
    margin-bottom: 10px;
    font-weight: bold;
  }
  p {
    font-size: 14px;
    line-height: 1.6;
  }
  input,
  button {
    font: inherit;
  }
  input:focus-visible,
  button:focus-visible {
    outline: 2px solid ${colorBrand.heavy};
    outline-offset: 2px;
  }
  input {
    box-sizing: border-box;
    width: 100%;
    padding: 8px;
    border: 1px solid ${colorGrayscale.gray500};
    border-radius: 4px;
  }
`
const Chips = styled.ul`
  list-style: none;
  padding: 0;
  margin: 0 0 10px;
  li {
    display: flex;
    gap: 8px;
    justify-content: space-between;
    align-items: center;
    margin: 6px 0;
    overflow-wrap: anywhere;
  }
  span {
    min-width: 0;
  }
  button {
    flex-shrink: 0;
    padding: 4px 10px;
    border: 1px solid ${colorGrayscale.gray500};
    border-radius: 4px;
    background: ${colorGrayscale.white};
    color: ${colorBrand.heavy};
    cursor: pointer;
  }
`
const Options = styled.ul`
  list-style: none;
  padding: 0;
  margin: 8px 0 0;
  max-height: 280px;
  overflow-y: auto;
  border: 1px solid ${colorGrayscale.gray300};
  border-radius: 4px;
  li {
    padding: 10px;
    cursor: pointer;
    overflow-wrap: anywhere;
  }
  li[aria-selected='true'] {
    background: ${colorGrayscale.gray200};
  }
  small {
    white-space: nowrap;
    color: ${colorGrayscale.gray700};
  }
`

/** Multi-value combobox. Applied IDs belong to the URL; draft/lookup names do not.
 * Dictionary counts describe the whole archive, not current result facets, so
 * only numbers present in the current facet response may be displayed here.
 */
export default function FilterTags({ facets, selected, onChange, apiOrigin }) {
  const [draft, setDraft] = useState('')
  const [focused, setFocused] = useState(false)
  const [composing, setComposing] = useState(false)
  const [active, setActive] = useState({ key: null, index: -1 })
  const [labels, setLabels] = useState({
    origin: null,
    names: Object.create(null),
  })
  const input = useRef(null)
  const composition = useRef(false)
  const id = useId()
  const limited = selected.length >= SEARCH_FILTER_MAX_VALUES
  const lookup = useSearchTags(
    apiOrigin,
    draft,
    focused && !composing && !limited
  )
  const facetsOptions = getFacetOptions('tags', facets, selected)
  const needle = draft.trim()
  const candidates = needle
    ? lookup.records
    : facetsOptions.filter(option => option.count !== 0)
  const options = candidates.filter(option => !selected.includes(option.id))
  const open = focused && !composing && !limited
  const key = JSON.stringify([
    apiOrigin,
    needle,
    options.map(option => option.id),
  ])
  const activeIndex =
    open && active.key === key && active.index < options.length
      ? active.index
      : -1
  const nameFor = option =>
    option.name && option.name !== option.id
      ? option.name
      : (labels.origin === apiOrigin && labels.names[option.id]) || option.id
  const countFor = option => {
    const facet = facetsOptions.find(value => value.id === option.id)
    return facet ? facet.count : null
  }
  const clearActive = () => setActive({ key: null, index: -1 })
  useEffect(() => {
    if (activeIndex < 0 || !input.current) return
    const option = input.current.ownerDocument.getElementById(
      `${id}-option-${activeIndex}`
    )
    if (option && typeof option.scrollIntoView === 'function')
      option.scrollIntoView({ block: 'nearest' })
  }, [activeIndex, key, id])

  const choose = option => {
    if (composition.current || limited || selected.includes(option.id)) return
    // Keep at most the selected labels; never accumulate an unbounded lookup cache.
    const names = Object.create(null)
    selected.forEach(value => {
      if (labels.origin === apiOrigin && labels.names[value])
        names[value] = labels.names[value]
    })
    names[option.id] = option.name || option.id
    setLabels({ origin: apiOrigin, names })
    setDraft('')
    clearActive()
    onChange([...selected, option.id])
    input.current.focus()
    setFocused(true)
  }
  const keyDown = event => {
    if (
      composition.current ||
      event.nativeEvent.isComposing ||
      event.keyCode === 229
    )
      return
    if (event.key === 'Escape') {
      event.preventDefault()
      setFocused(false)
      clearActive()
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      setFocused(true)
      if (!options.length || limited) return
      setActive({
        key,
        index:
          event.key === 'ArrowDown'
            ? (activeIndex + 1) % options.length
            : (activeIndex <= 0 ? options.length : activeIndex) - 1,
      })
    } else if (event.key === 'Enter') {
      event.preventDefault()
      if (activeIndex >= 0) choose(options[activeIndex])
    }
  }
  return (
    <Fieldset aria-label="標籤篩選">
      <legend>標籤</legend>
      {selected.length ? (
        <Chips aria-label="已選標籤">
          {facetsOptions
            .filter(option => selected.includes(option.id))
            .map(option => (
              <li key={option.id}>
                <span>
                  {nameFor(option)}
                  {option.count !== null ? (
                    <small>（{option.count}）</small>
                  ) : null}
                </span>
                <button
                  type="button"
                  aria-label={`移除標籤：${nameFor(option)}`}
                  onClick={() => {
                    onChange(selected.filter(value => value !== option.id))
                    input.current.focus()
                    setFocused(true)
                    clearActive()
                  }}
                >
                  ×
                </button>
              </li>
            ))}
        </Chips>
      ) : null}
      <input
        ref={input}
        type="search"
        role="combobox"
        aria-label="搜尋標籤選項"
        aria-autocomplete="list"
        aria-expanded={Boolean(open && options.length)}
        aria-controls={open && options.length ? `${id}-list` : undefined}
        aria-activedescendant={
          activeIndex >= 0 ? `${id}-option-${activeIndex}` : undefined
        }
        aria-describedby={`${id}-help`}
        aria-disabled={limited}
        readOnly={limited}
        placeholder="輸入標籤名稱"
        maxLength={100}
        autoComplete="off"
        value={draft}
        onFocus={() => {
          setFocused(true)
          clearActive()
        }}
        onBlur={() => {
          setFocused(false)
          clearActive()
        }}
        onChange={event => {
          if (!limited) {
            setDraft(event.target.value)
            setFocused(true)
            clearActive()
          }
        }}
        onKeyDown={keyDown}
        onCompositionStart={() => {
          composition.current = true
          setComposing(true)
          clearActive()
        }}
        onCompositionEnd={() => {
          composition.current = false
          setComposing(false)
        }}
      />
      <p id={`${id}-help`}>
        {limited
          ? `每組最多選擇 ${SEARCH_FILTER_MAX_VALUES} 項，請先移除已選標籤。`
          : '輸入名稱尋找標籤，使用方向鍵及 Enter 選取。'}
      </p>
      {open && needle && lookup.status === 'loading' ? (
        <p role="status">載入標籤建議中…</p>
      ) : null}
      {open && needle && (lookup.status === 'failed' || !apiOrigin) ? (
        <p role="status">標籤建議暫時無法載入，已選標籤仍可移除。</p>
      ) : null}
      {open && !options.length && (!needle || lookup.status === 'succeeded') ? (
        <p role="status">沒有可選取的標籤。</p>
      ) : null}
      {open && options.length ? (
        <Options role="listbox" id={`${id}-list`} aria-label="標籤建議">
          {options.map((option, index) => (
            <li
              role="option"
              id={`${id}-option-${index}`}
              key={option.id}
              aria-selected={activeIndex === index}
              onPointerDown={event => event.preventDefault()}
              onMouseDown={event => event.preventDefault()}
              onMouseEnter={() => setActive({ key, index })}
              onClick={() => choose(option)}
            >
              {option.name || option.id}
              {countFor(option) !== null ? (
                <small>（{countFor(option)}）</small>
              ) : null}
            </li>
          ))}
        </Options>
      ) : null}
    </Fieldset>
  )
}
FilterTags.propTypes = {
  facets: PropTypes.object,
  selected: PropTypes.arrayOf(PropTypes.string).isRequired,
  onChange: PropTypes.func.isRequired,
  apiOrigin: PropTypes.string,
}
