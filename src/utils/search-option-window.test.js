/* global describe, it */
import assert from 'assert'
import React from 'react'
import { renderToString } from 'react-dom/server'
import VirtualizedOptions from '../components/search/VirtualizedOptions'
import FacetFilter from '../components/search/FacetFilter'
import {
  optionOffsets,
  optionWindow,
  optionScrollTop,
} from './search-option-window'

const items = Array.from({ length: 1000 }, (_, index) => ({
  id: `item-${index}`,
  name: `Name ${index}`,
  count: 1,
}))

describe('Variable-height option window calculations and SSR', () => {
  it('returns empty offsets/window for an empty list', () => {
    assert.deepStrictEqual(optionOffsets([]), [0])
    assert.deepStrictEqual(optionWindow([0], 0, 280), { start: 0, end: 0 })
  })
  it('uses estimates for unmeasured rows', () => {
    assert.deepStrictEqual(optionOffsets(items.slice(0, 3)), [0, 40, 80, 120])
    assert.deepStrictEqual(optionOffsets(items.slice(0, 2), new Map(), 25), [
      0,
      25,
      50,
    ])
  })
  it('uses stable IDs for measurements after filtering/reordering', () => {
    const heights = new Map([['item-0', 100], ['item-2', 65]])
    assert.deepStrictEqual(optionOffsets([items[2], items[0]], heights), [
      0,
      65,
      165,
    ])
  })
  it('rejects invalid height estimates/measurements', () => {
    const heights = new Map([['item-0', -5], ['item-1', Infinity]])
    assert.deepStrictEqual(optionOffsets(items.slice(0, 3), heights, NaN), [
      0,
      40,
      80,
      120,
    ])
  })
  it('uses half-open windows at exact boundaries', () => {
    assert.deepStrictEqual(optionWindow(optionOffsets(items), 80, 80, 0), {
      start: 2,
      end: 4,
    })
  })
  it('includes partially visible variable-height rows', () => {
    assert.deepStrictEqual(optionWindow([0, 40, 150, 190, 300], 60, 100, 0), {
      start: 1,
      end: 3,
    })
  })
  it('clamps scrolling and overscan at either end', () => {
    const offsets = optionOffsets(items)
    assert.deepStrictEqual(optionWindow(offsets, -100, 80), {
      start: 0,
      end: 5,
    })
    assert.deepStrictEqual(optionWindow(offsets, 999999, 80), {
      start: 995,
      end: 1000,
    })
    assert.deepStrictEqual(optionWindow(offsets, 80, 80, -2), {
      start: 2,
      end: 4,
    })
  })
  it('renders all rows when the viewport is larger than the list', () => {
    assert.deepStrictEqual(optionWindow([0, 40, 80], 70, 300), {
      start: 0,
      end: 2,
    })
  })
  it('keeps already visible rows stationary and minimally reveals others', () => {
    const offsets = optionOffsets(items)
    assert.strictEqual(optionScrollTop(offsets, 3, 80, 120), 80)
    assert.strictEqual(optionScrollTop(offsets, 1, 80, 120), 40)
    assert.strictEqual(optionScrollTop(offsets, 5, 80, 120), 120)
    assert.strictEqual(optionScrollTop(offsets, -1, 80, 120), 80)
    assert.strictEqual(optionScrollTop(offsets, 1000, 80, 120), 80)
  })
  it('aligns oversized rows at their start', () => {
    assert.strictEqual(optionScrollTop([0, 40, 600, 640], 1, 100, 280), 40)
  })
  it('renders every row on the server without window/document', () => {
    assert.strictEqual(typeof window, 'undefined')
    const html = renderToString(
      <VirtualizedOptions
        items={items}
        renderItem={(item, index, props) => <div {...props}>{item.name}</div>}
      />
    )
    assert.strictEqual((html.match(/data-virtual-index=/g) || []).length, 1000)
    assert(!html.includes('data-windowed'))
    assert(html.includes('Name 999'))
  })
  it('preserves all native facet checkboxes in SSR/no-JS markup', () => {
    const html = renderToString(
      <FacetFilter
        field="authors"
        facets={{ authors: items }}
        selected={['item-999']}
        onChange={() => {}}
        searchable
      />
    )
    assert.strictEqual((html.match(/type="checkbox"/g) || []).length, 1000)
    const checkbox = html.match(/<input[^>]*value="item-999"[^>]*>/)[0]
    assert(checkbox.includes('checked=""'))
  })
})
