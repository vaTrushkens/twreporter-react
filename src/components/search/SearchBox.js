import React, { useEffect, useRef, useState } from 'react'
import PropTypes from 'prop-types'
import { styled } from 'styled-components'
import {
  colorBrand,
  colorGrayscale,
} from '@twreporter/core/lib/constants/color'
import SearchIcon from '../../../static/asset/search.svg'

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

/** Draft input stays local; only submission/clear updates applied URL criteria. */
export default function SearchBox({ value, onSearch }) {
  const [draft, setDraft] = useState(value)
  const input = useRef(null)
  const composing = useRef(false)
  useEffect(() => {
    setDraft(value)
  }, [value])

  const submit = event => {
    event.preventDefault()
    if (!composing.current) onSearch(draft)
  }
  const clear = () => {
    setDraft('')
    onSearch('')
    input.current.focus()
  }

  return (
    <Form role="search" aria-label="文章搜尋" onSubmit={submit}>
      <Field>
        <Input
          ref={input}
          type="search"
          name="q"
          aria-label="搜尋關鍵字"
          placeholder="搜尋報導者文章"
          autoComplete="off"
          value={draft}
          onChange={event => setDraft(event.target.value)}
          onCompositionStart={() => {
            composing.current = true
          }}
          onCompositionEnd={() => {
            composing.current = false
          }}
        />
        {draft ? (
          <ClearButton type="button" aria-label="清除搜尋字詞" onClick={clear}>
            ×
          </ClearButton>
        ) : null}
      </Field>
      <Button type="submit">
        <SearchIcon aria-hidden="true" focusable="false" />
        搜尋
      </Button>
    </Form>
  )
}

SearchBox.propTypes = {
  value: PropTypes.string.isRequired,
  onSearch: PropTypes.func.isRequired,
}
