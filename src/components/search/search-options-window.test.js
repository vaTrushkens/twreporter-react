/* global describe, it, beforeEach, afterEach, after */
import assert from 'assert'
import React, { act, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import { Simulate } from 'react-dom/test-utils'
import VirtualizedOptions from './VirtualizedOptions'
import FacetFilter from './FacetFilter'
import FilterTags from './FilterTags'
import restoreSearchTestDom from '../../test/setup-search-dom'

const items = Array.from({ length: 1000 }, (_, index) => ({
  id: `item-${index}`,
  name: `Name ${index}`,
  count: 1,
}))

describe('Windowed filter options DOM interactions', () => {
  let host, root, rect, width, heights, observers, originalObserver
  beforeEach(() => {
    host = document.createElement('div')
    document.body.appendChild(host)
    root = createRoot(host)
    width = 300
    heights = new Map()
    observers = []
    rect = window.HTMLElement.prototype.getBoundingClientRect
    window.HTMLElement.prototype.getBoundingClientRect = function() {
      const index = this.getAttribute('data-virtual-index')
      return {
        width,
        height: index === null ? 280 : heights.get(Number(index)) || 40,
        top: 0,
        left: 0,
        bottom: 0,
        right: width,
      }
    }
    originalObserver = window.ResizeObserver
    window.ResizeObserver = class {
      constructor(callback) {
        this.callback = callback
        observers.push(this)
      }
      observe() {}
      disconnect() {
        this.disconnected = true
      }
    }
  })
  afterEach(async () => {
    await act(async () => root.unmount())
    host.remove()
    window.HTMLElement.prototype.getBoundingClientRect = rect
    window.ResizeObserver = originalObserver
  })
  after(() => restoreSearchTestDom())
  const draw = async element => act(async () => root.render(element))
  const rows = () => Array.from(host.querySelectorAll('[data-virtual-index]'))
  const list = () => host.querySelector('[data-windowed]')
  const scroll = async top =>
    act(async () => {
      list().scrollTop = top
      Simulate.scroll(list())
    })
  const resize = async () =>
    act(async () => {
      observers
        .filter(observer => !observer.disconnected)
        .forEach(observer => observer.callback())
      await new Promise(resolve => setTimeout(resolve, 35))
    })
  const key = async (node, value, extra = {}) => {
    let prevented = false
    await act(async () =>
      Simulate.keyDown(node, {
        key: value,
        preventDefault: () => {
          prevented = true
        },
        ...extra,
      })
    )
    return prevented
  }
  const facets = (values = items, selected = [], onChange = () => {}) => (
    <FacetFilter
      field="authors"
      facets={{ authors: values }}
      selected={selected}
      onChange={onChange}
      searchable
    />
  )
  const simple = (values = items, activeIndex = -1) => (
    <VirtualizedOptions
      items={values}
      activeIndex={activeIndex}
      renderItem={(item, index, props) => (
        <div {...props}>
          <input aria-label={item.name} type="checkbox" />
        </div>
      )}
    />
  )

  it('keeps short lists complete and windows only above forty items', async () => {
    await draw(simple(items.slice(0, 40)))
    assert.strictEqual(rows().length, 40)
    assert.strictEqual(list(), null)
    await draw(simple(items.slice(0, 41)))
    assert(list())
    assert(rows().length < 15)
  })
  it('mounts a bounded window from a thousand rows and reaches both ends', async () => {
    await draw(simple())
    assert(rows().length < 15)
    assert.strictEqual(rows()[0].getAttribute('data-virtual-index'), '0')
    await scroll(39720)
    assert(rows().length < 15)
    assert.strictEqual(
      rows()
        .slice(-1)[0]
        .getAttribute('data-virtual-index'),
      '999'
    )
    await scroll(0)
    assert.strictEqual(rows()[0].getAttribute('data-virtual-index'), '0')
  })
  it('keeps focused rows mounted during manual scrolling', async () => {
    await draw(simple())
    const control = rows()[0].querySelector('input')
    await act(async () => control.focus())
    await scroll(20000)
    assert.strictEqual(document.activeElement, control)
    assert(control.isConnected)
    assert(rows().length < 20)
    assert.strictEqual(list().scrollTop, 20000)
  })
  it('mounts active options outside the window without forcing manual scroll back', async () => {
    await draw(simple(items, 999))
    assert(host.querySelector('[data-virtual-index="999"]'))
    assert(list().scrollTop > 39000)
    await scroll(0)
    assert(host.querySelector('[data-virtual-index="999"]'))
    assert.strictEqual(list().scrollTop, 0)
  })
  it('reveals an oversized active row after its estimated height is measured', async () => {
    heights.set(999, 400)
    await draw(simple(items, 999))
    assert.strictEqual(list().scrollTop, 39960)
    await scroll(0)
    width = 200
    await resize()
    assert.strictEqual(list().scrollTop, 0)
  })
  it('makes every native checkbox reachable by Tab and Shift+Tab', async () => {
    await draw(facets(items.slice(0, 80)))
    await act(async () => host.querySelector('input[type="checkbox"]').focus())
    for (let index = 1; index < 80; index++) {
      assert(await key(document.activeElement, 'Tab'))
      assert.strictEqual(document.activeElement.value, `item-${index}`)
    }
    assert.strictEqual(await key(document.activeElement, 'Tab'), false)
    for (let index = 78; index >= 0; index--) {
      assert(await key(document.activeElement, 'Tab', { shiftKey: true }))
      assert.strictEqual(document.activeElement.value, `item-${index}`)
    }
    assert.strictEqual(
      await key(document.activeElement, 'Tab', { shiftKey: true }),
      false
    )
  })
  it('supports Home/End and arrows, skipping disabled zero-count values', async () => {
    const values = items.map((item, index) =>
      index === 1 ? { ...item, count: 0 } : item
    )
    await draw(facets(values))
    await act(async () => host.querySelector('input[type="checkbox"]').focus())
    await key(document.activeElement, 'ArrowDown')
    assert.strictEqual(document.activeElement.value, 'item-2')
    await key(document.activeElement, 'End')
    assert.strictEqual(document.activeElement.value, 'item-999')
    await key(document.activeElement, 'Home')
    assert.strictEqual(document.activeElement.value, 'item-0')
    await key(document.activeElement, 'ArrowUp')
    assert.strictEqual(document.activeElement.value, 'item-0')
  })
  it('keeps selected zero-count IDs removable and retains logical ARIA positions', async () => {
    const values = items.map((item, index) =>
      index === 999 ? { ...item, count: 0 } : item
    )
    let change
    await draw(
      facets(values, ['item-999'], next => {
        change = next
      })
    )
    await scroll(39720)
    const control = host.querySelector('input[value="item-999"]')
    assert(control.checked)
    assert(!control.disabled)
    const row = control.closest('[role="listitem"]')
    assert.strictEqual(row.getAttribute('aria-setsize'), '1000')
    assert.strictEqual(row.getAttribute('aria-posinset'), '1000')
    await act(async () => Simulate.change(control))
    assert.deepStrictEqual(change, [])
  })
  it('resets offset after local filtering and keeps selected values', async () => {
    await draw(facets(items, ['item-0']))
    await scroll(20000)
    await act(async () =>
      Simulate.change(host.querySelector('input[type="search"]'), {
        target: { value: 'Name 999' },
      })
    )
    assert.strictEqual(list(), null)
    assert.strictEqual(rows().length, 2)
    assert(host.querySelector('input[value="item-0"]'))
    assert(host.querySelector('input[value="item-999"]'))
    assert.strictEqual(rows()[0].parentElement.scrollTop, 0)
  })
  it('moves focus to the list only if an update removed the focused row', async () => {
    await draw(simple())
    await act(async () =>
      rows()[0]
        .querySelector('input')
        .focus()
    )
    await draw(simple(items.slice(500)))
    assert.strictEqual(document.activeElement, list())
    assert.strictEqual(list().scrollTop, 0)
  })
  it('measures wrapped rows and preserves the viewport anchor during resize', async () => {
    await draw(simple())
    await scroll(400)
    heights.set(7, 120)
    width = 180
    await resize()
    assert.strictEqual(list().scrollTop, 480)
    const spacer = list().firstElementChild
    assert.strictEqual(spacer.getAttribute('aria-hidden'), 'true')
    assert.strictEqual(spacer.style.height, '280px')
    assert(rows().length < 20)
  })
  it('remeasures without ResizeObserver on window resize', async () => {
    window.ResizeObserver = undefined
    await draw(simple())
    await scroll(400)
    heights.set(7, 100)
    await act(async () => {
      window.dispatchEvent(new window.Event('resize'))
      await new Promise(resolve => setTimeout(resolve, 35))
    })
    assert.strictEqual(list().scrollTop, 460)
  })
  it('cleans up observers when unmounted', async () => {
    await draw(simple())
    await draw(null)
    assert(observers.length > 0)
    assert(observers.every(observer => observer.disconnected))
  })
  it('retains valid tag activedescendant nodes and keyboard selection at the end', async () => {
    let selected
    await draw(
      <FilterTags
        facets={{ tags: items }}
        selected={[]}
        onChange={next => {
          selected = next
        }}
      />
    )
    const input = host.querySelector('[role="combobox"]')
    await act(async () => input.focus())
    assert(list())
    assert(rows().length < 15)
    await key(input, 'ArrowUp')
    const active = document.getElementById(
      input.getAttribute('aria-activedescendant')
    )
    assert(active)
    assert.strictEqual(active.textContent, 'Name 999（1）')
    assert.strictEqual(active.getAttribute('aria-posinset'), '1000')
    assert.strictEqual(active.getAttribute('aria-setsize'), '1000')
    assert.strictEqual(document.activeElement, input)
    await key(input, 'Enter')
    assert.deepStrictEqual(selected, ['item-999'])
  })
  it('focusIndex can reveal an unmounted row by stable ID', async () => {
    function Harness() {
      const ref = useRef(null)
      return (
        <>
          <button onClick={() => ref.current.focusIndex(700)}>Jump</button>
          <VirtualizedOptions
            ref={ref}
            items={items}
            renderItem={(item, index, props) => (
              <div {...props}>
                <button>{item.id}</button>
              </div>
            )}
          />
        </>
      )
    }
    await draw(<Harness />)
    await act(async () => Simulate.click(host.querySelector('button')))
    assert.strictEqual(document.activeElement.textContent, 'item-700')
    assert(list().scrollTop > 27000)
  })
})
