import React, { useEffect, useId, useState } from 'react'
import PropTypes from 'prop-types'
import { styled } from 'styled-components'
import {
  colorBrand,
  colorGrayscale,
} from '@twreporter/core/lib/constants/color'
import { SEARCH_DATE_PRESETS } from '../../constants/search'
import { normalizeSearchParams } from '../../utils/search-query'
import { PERIOD_LABELS } from './filter-options'

const Form = styled.form`
  fieldset {
    border: 0;
    margin: 0;
    padding: 0;
    min-width: 0;
  }
  legend {
    font-weight: bold;
    margin-bottom: 10px;
  }
  label {
    display: block;
    margin-bottom: 12px;
  }
  input,
  select {
    box-sizing: border-box;
    width: 100%;
    padding: 8px;
    margin-top: 6px;
    border: 1px solid ${colorGrayscale.gray500};
    border-radius: 4px;
    font: inherit;
  }
  button {
    padding: 8px 12px;
    border: 1px solid ${colorBrand.heavy};
    border-radius: 4px;
    background: ${colorGrayscale.white};
    color: ${colorBrand.heavy};
    cursor: pointer;
    font: inherit;
  }
  input:focus-visible,
  select:focus-visible,
  button:focus-visible {
    outline: 2px solid ${colorBrand.heavy};
    outline-offset: 2px;
  }
  p {
    font-size: 14px;
    line-height: 1.6;
  }
`

/** Absolute dates are a local draft until Apply, so partial/reversed ranges never
 * silently broaden the applied URL. Calendar validation reuses the URL contract.
 */
export default function DateRangePicker({ params, onChange }) {
  const [from, setFrom] = useState(params.from)
  const [to, setTo] = useState(params.to)
  const [error, setError] = useState('')
  const id = useId()
  useEffect(() => {
    setFrom(params.from)
    setTo(params.to)
    setError('')
  }, [params.from, params.to, params.datePreset])
  const apply = event => {
    event.preventDefault()
    const normalized = normalizeSearchParams({ from, to })
    if (normalized.from !== from || normalized.to !== to) {
      setError('請輸入有效日期，且開始日期不得晚於結束日期。')
      return
    }
    setError('')
    onChange({ datePreset: '', from, to })
  }
  return (
    <Form aria-label="日期篩選" onSubmit={apply} noValidate>
      <fieldset aria-describedby={`${id}-help`}>
        <legend>發表日期</legend>
        <label>
          快捷期間
          <select
            name="datePreset"
            value={params.datePreset}
            onChange={event =>
              onChange({ datePreset: event.target.value, from: '', to: '' })
            }
          >
            <option value="">不限快捷期間</option>
            {SEARCH_DATE_PRESETS.map(period => (
              <option key={period} value={period}>
                {PERIOD_LABELS[period]}
              </option>
            ))}
          </select>
        </label>
        <label>
          開始日期
          <input
            type="date"
            name="from"
            value={from}
            aria-invalid={Boolean(error)}
            aria-describedby={error ? `${id}-error` : undefined}
            onChange={event => {
              setFrom(event.target.value)
              setError('')
            }}
          />
        </label>
        <label>
          結束日期
          <input
            type="date"
            name="to"
            value={to}
            aria-invalid={Boolean(error)}
            aria-describedby={error ? `${id}-error` : undefined}
            onChange={event => {
              setTo(event.target.value)
              setError('')
            }}
          />
        </label>
        <button type="submit">套用日期範圍</button>
        <p id={`${id}-help`}>
          日期以台北時間（UTC+08:00）計算，包含開始與結束當日。可只填一端；套用範圍會取代快捷期間。
        </p>
        {error ? (
          <p id={`${id}-error`} role="alert">
            {error}
          </p>
        ) : null}
      </fieldset>
    </Form>
  )
}
DateRangePicker.propTypes = {
  params: PropTypes.object.isRequired,
  onChange: PropTypes.func.isRequired,
}
