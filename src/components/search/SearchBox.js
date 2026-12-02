import React, { useEffect, useId, useRef, useState } from 'react'
import PropTypes from 'prop-types'
import { styled } from 'styled-components'
import {
  colorBrand,
  colorGrayscale,
} from '@twreporter/core/lib/constants/color'
import SearchIcon from '../../../static/asset/search.svg'
import useSearchDiscovery from '../../hooks/use-search-discovery'
import { normalizeSearchParams } from '../../utils/search-query'

const Container = styled.div`
  position: relative;
`
const Form = styled.form`
  display: flex;
  gap: 8px;
  width: 100%;
  align-items: stretch;
`
const Field = styled.div`
  display: flex;
  flex: 1;
  min-width: 0;
  border: 1px solid ${colorGrayscale.gray500};
  border-radius: 4px;
  &:focus-within {
    outline: 2px solid ${colorBrand.heavy};
  }
`
const Input = styled.input`
  width: 100%;
  min-width: 0;
  padding: 12px;
  border: 0;
  background: transparent;
  font: inherit;
  color: ${colorGrayscale.gray900};
  &:focus {
    outline: none;
  }
`
const Button = styled.button`
  padding: 10px 14px;
  border: 1px solid ${colorBrand.heavy};
  border-radius: 4px;
  color: ${colorGrayscale.white};
  background: ${colorBrand.heavy};
  font: inherit;
  cursor: pointer;
  white-space: nowrap;
  &:focus-visible {
    outline: 2px solid ${colorBrand.dark};
    outline-offset: 3px;
  }
  svg {
    width: 18px;
    height: 18px;
    margin-right: 6px;
    vertical-align: middle;
  }
`
const ClearButton = styled.button`
  border: 0;
  padding: 0 12px;
  background: transparent;
  color: ${colorGrayscale.gray800};
  font-size: 24px;
  cursor: pointer;
  &:focus-visible {
    outline: 2px solid ${colorBrand.heavy};
  }
`
const Dropdown = styled.div`
  position: absolute;
  top: 100%;
  left: 0;
  right: 0;
  z-index: 2;
  padding: 12px;
  border: 1px solid ${colorGrayscale.gray500};
  border-radius: 4px;
  background: ${colorGrayscale.white};
  box-shadow: 0 4px 8px rgba(0, 0, 0, 0.12);
  p {
    margin: 0 0 8px;
    line-height: 1.6;
  }
  ul {
    list-style: none;
    margin: 0;
    padding: 0;
    max-height: 320px;
    overflow-y: auto;
  }
  li {
    padding: 10px;
    cursor: pointer;
    overflow-wrap: anywhere;
  }
  li[aria-selected='true'] {
    background: ${colorGrayscale.gray200};
  }
`

/** Draft stays local. Suggestions never apply URL criteria until explicit selection. */
export default function SearchBox({
  value,
  onSearch,
  apiOrigin,
  resetVersion = 0,
}) {
  const [draft, setDraft] = useState(value)
  const [focused, setFocused] = useState(false)
  const [composing, setComposing] = useState(false)
  const [active, setActive] = useState(-1)
  const input = useRef(null)
  const composition = useRef(false)
  const skipImeSubmit = useRef(false)
  const id = useId()
  const discovery = useSearchDiscovery(apiOrigin, draft, focused && !composing)
  const open = focused && !composing && discovery.status !== 'idle'
  const options = open ? discovery.queries : []
  const activeIndex = active >= 0 && active < options.length ? active : -1
  useEffect(() => {
    setDraft(value)
    setActive(-1)
    setFocused(false)
  }, [value, resetVersion])
  useEffect(() => {
    if (activeIndex < 0 || !input.current) return
    const option = input.current.ownerDocument.getElementById(
      `${id}-option-${activeIndex}`
    )
    if (option && typeof option.scrollIntoView === 'function')
      option.scrollIntoView({ block: 'nearest' })
  }, [activeIndex, id])

  const choose = query => {
    const applied = normalizeSearchParams({ q: query }).q
    setDraft(applied)
    setActive(-1)
    setFocused(false)
    onSearch(applied)
  }
  const submit = event => {
    event.preventDefault()
    if (!composition.current && !skipImeSubmit.current) choose(draft)
  }
  const clear = () => {
    setDraft('')
    setActive(-1)
    onSearch('')
    input.current.focus()
    setFocused(true)
  }
  const keyDown = event => {
    if (
      composition.current ||
      event.nativeEvent.isComposing ||
      event.keyCode === 229
    ) {
      // Some browsers submit after compositionend for the same IME Enter key.
      if (event.key === 'Enter' || event.keyCode === 229)
        skipImeSubmit.current = true
      return
    }
    skipImeSubmit.current = false
    if (event.key === 'Escape') {
      event.preventDefault()
      setFocused(false)
      setActive(-1)
    } else if (
      options.length &&
      (event.key === 'ArrowDown' || event.key === 'ArrowUp')
    ) {
      event.preventDefault()
      setActive(
        event.key === 'ArrowDown'
          ? (activeIndex + 1) % options.length
          : (activeIndex <= 0 ? options.length : activeIndex) - 1
      )
    } else if (event.key === 'Enter' && activeIndex >= 0) {
      event.preventDefault()
      choose(options[activeIndex])
    }
  }
  return (
    <Container>
      <Form role="search" aria-label="文章搜尋" onSubmit={submit}>
        <Field>
          <Input
            ref={input}
            type="search"
            name="q"
            role="combobox"
            aria-label="搜尋關鍵字"
            aria-autocomplete="list"
            aria-expanded={Boolean(open && options.length)}
            aria-controls={open && options.length ? `${id}-list` : undefined}
            aria-activedescendant={
              activeIndex >= 0 ? `${id}-option-${activeIndex}` : undefined
            }
            placeholder="搜尋報導者文章"
            autoComplete="off"
            value={draft}
            onFocus={() => {
              setFocused(true)
              setActive(-1)
            }}
            onBlur={() => {
              setFocused(false)
              setActive(-1)
            }}
            onChange={event => {
              setDraft(event.target.value)
              setActive(-1)
              setFocused(true)
            }}
            onKeyDown={keyDown}
            onCompositionStart={() => {
              composition.current = true
              setComposing(true)
              setActive(-1)
            }}
            onCompositionEnd={() => {
              composition.current = false
              setComposing(false)
            }}
          />
          {draft ? (
            <ClearButton
              type="button"
              aria-label="清除搜尋字詞"
              onClick={clear}
            >
              ×
            </ClearButton>
          ) : null}
        </Field>
        <Button
          type="submit"
          onClick={() => {
            skipImeSubmit.current = false
          }}
        >
          <SearchIcon aria-hidden="true" focusable="false" />
          搜尋
        </Button>
      </Form>
      {open ? (
        <Dropdown>
          <p>
            {discovery.mode === 'popular'
              ? `熱門搜尋${discovery.demo ? '（示範查詢，非實際統計）' : ''}`
              : '搜尋建議'}
          </p>
          {discovery.status === 'loading' ? (
            <p role="status">載入建議中…</p>
          ) : null}
          {discovery.status === 'failed' ? (
            <p role="status">建議暫時無法載入，仍可直接搜尋。</p>
          ) : null}
          {discovery.status === 'succeeded' && !options.length ? (
            <p role="status">沒有搜尋建議，請直接送出查詢。</p>
          ) : null}
          {options.length ? (
            <ul
              role="listbox"
              id={`${id}-list`}
              aria-label={
                discovery.mode === 'popular' ? '熱門搜尋' : '搜尋建議'
              }
            >
              {options.map((query, index) => (
                <li
                  role="option"
                  key={query}
                  id={`${id}-option-${index}`}
                  aria-selected={activeIndex === index}
                  onPointerDown={event => event.preventDefault()}
                  onMouseDown={event => event.preventDefault()}
                  onMouseEnter={() => setActive(index)}
                  onClick={() => choose(query)}
                >
                  {query}
                </li>
              ))}
            </ul>
          ) : null}
        </Dropdown>
      ) : null}
    </Container>
  )
}
SearchBox.propTypes = {
  value: PropTypes.string.isRequired,
  onSearch: PropTypes.func.isRequired,
  apiOrigin: PropTypes.string,
  resetVersion: PropTypes.number,
}
