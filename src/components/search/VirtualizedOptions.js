import React, {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import PropTypes from 'prop-types'
import {
  optionOffsets,
  optionScrollTop,
  optionWindow,
} from '../../utils/search-option-window'

const useClientLayoutEffect =
  typeof window === 'undefined' ? useEffect : useLayoutEffect

/** Variable-height windowing for facet/listbox options, not paginated articles.
 * SSR/no-JS renders every row. Client windows lists over 40 rows, measures actual
 * heights and preserves a scroll anchor when measurements or width change.
 * Focused/active rows stay mounted even outside the viewport. Native checkbox
 * consumers can use focusIndex() to cross an unmounted gap with Tab/arrows.
 */
const VirtualizedOptions = forwardRef(function VirtualizedOptions(
  {
    items,
    renderItem,
    component: Container = 'div',
    spacerTag: Spacer = 'div',
    activeIndex = -1,
    onKeyDown,
    ...props
  },
  ref
) {
  const container = useRef(null)
  const nodes = useRef(new Map())
  const anchor = useRef(null)
  const pendingFocus = useRef(null)
  const reveal = useRef(null)
  const previousIds = useRef(null)
  const [mounted, setMounted] = useState(false)
  const [pinned, setPinned] = useState(null)
  const [metrics, setMetrics] = useState({ width: 0, heights: new Map() })
  const [viewport, setViewport] = useState({ top: 0, height: 280 })
  const ids = JSON.stringify(items.map(item => item.id))
  // Labels/counts can change heights even when their IDs stay the same.
  const content = JSON.stringify(
    items.map(item => [item.id, item.name, item.count])
  )
  const virtual = mounted && items.length > 40
  const offsets = optionOffsets(items, metrics.heights)
  const range = virtual
    ? optionWindow(offsets, viewport.top, viewport.height)
    : { start: 0, end: items.length }
  const indices = new Set()
  for (let index = range.start; index < range.end; index++) indices.add(index)
  if (activeIndex >= 0 && activeIndex < items.length) indices.add(activeIndex)
  const pinnedIndex = items.findIndex(item => item.id === pinned)
  if (pinnedIndex >= 0) indices.add(pinnedIndex)
  const rendered = Array.from(indices).sort((a, b) => a - b)
  const renderedKey = rendered.join(',')
  const readViewport = () => {
    const element = container.current
    if (!element) return
    const top = element.scrollTop
    const height = element.clientHeight || 280
    setViewport(previous =>
      previous.top === top && previous.height === height
        ? previous
        : { top, height }
    )
  }
  const scrollIndex = index => {
    const element = container.current
    if (!element || index < 0 || index >= items.length) return
    if (!virtual) {
      const node = nodes.current.get(items[index].id)
      if (node && typeof node.scrollIntoView === 'function')
        node.scrollIntoView({ block: 'nearest' })
    } else {
      element.scrollTop = optionScrollTop(
        offsets,
        index,
        element.scrollTop,
        element.clientHeight || 280
      )
      reveal.current = { id: items[index].id, top: element.scrollTop }
      readViewport()
    }
  }
  const focusNode = id => {
    const row = nodes.current.get(id)
    const control =
      row &&
      row.querySelector(
        'input:not([disabled]), button:not([disabled]), [tabindex]'
      )
    if (control) control.focus({ preventScroll: true })
    return Boolean(control)
  }
  useImperativeHandle(ref, () => ({
    focusIndex(index) {
      if (index < 0 || index >= items.length) return
      const id = items[index].id
      scrollIndex(index)
      if (!focusNode(id)) {
        pendingFocus.current = id
        setPinned(id)
      }
    },
  }))

  useClientLayoutEffect(() => {
    setMounted(true)
  }, [])
  useClientLayoutEffect(() => {
    const element = container.current
    if (!element) return
    if (previousIds.current !== ids) {
      previousIds.current = ids
      anchor.current = null
      reveal.current = null
      element.scrollTop = 0
      readViewport()
      if (pinned && pinnedIndex < 0) {
        // An API/filter update removed the focused row; do not leave focus on body.
        if (element.ownerDocument.activeElement === element.ownerDocument.body)
          element.focus({ preventScroll: true })
        setPinned(null)
        pendingFocus.current = null
      }
    }
    if (anchor.current) {
      const index = items.findIndex(item => item.id === anchor.current.id)
      if (index >= 0)
        element.scrollTop = Math.max(0, offsets[index] + anchor.current.delta)
      anchor.current = null
      readViewport()
    }
    if (pendingFocus.current && focusNode(pendingFocus.current))
      pendingFocus.current = null
  })
  // Do not continuously force the active row into view: readers may scroll away
  // while it remains mounted for aria-activedescendant.
  useClientLayoutEffect(() => {
    if (activeIndex >= 0) scrollIndex(activeIndex)
  }, [activeIndex, ids, mounted])
  // A newly mounted wrapped row may be taller than its estimate. Finish the
  // requested reveal after measurement, but cancel it on manual scrolling.
  useClientLayoutEffect(() => {
    if (reveal.current) {
      const index = items.findIndex(item => item.id === reveal.current.id)
      scrollIndex(index)
    }
  }, [metrics])

  useClientLayoutEffect(() => {
    const element = container.current
    if (!mounted || !element) return undefined
    let frame = null
    let alive = true
    const view = element.ownerDocument.defaultView
    const measure = () => {
      if (!alive) return
      const width = element.getBoundingClientRect().width
      const currentOffsets = optionOffsets(items, metrics.heights)
      const currentAnchor = optionWindow(
        currentOffsets,
        element.scrollTop,
        1,
        0
      ).start
      const next =
        width !== metrics.width ? new Map() : new Map(metrics.heights)
      const validIds = new Set(items.map(item => item.id))
      next.forEach((height, id) => {
        if (!validIds.has(id)) next.delete(id)
      })
      nodes.current.forEach((node, id) => {
        const height = node.getBoundingClientRect().height
        if (height > 0 && validIds.has(id)) next.set(id, height)
      })
      const changed =
        width !== metrics.width ||
        next.size !== metrics.heights.size ||
        Array.from(next).some(
          ([id, height]) => metrics.heights.get(id) !== height
        )
      if (changed) {
        if (virtual && items[currentAnchor])
          anchor.current = {
            id: items[currentAnchor].id,
            delta: element.scrollTop - currentOffsets[currentAnchor],
          }
        setMetrics({ width, heights: next })
      }
      readViewport()
    }
    const schedule = () => {
      if (frame !== null) view.cancelAnimationFrame(frame)
      frame = view.requestAnimationFrame(() => {
        frame = null
        measure()
      })
    }
    measure()
    const observer =
      typeof view.ResizeObserver === 'function'
        ? new view.ResizeObserver(schedule)
        : null
    if (observer) {
      observer.observe(element)
      nodes.current.forEach(node => observer.observe(node))
    }
    const details = element.closest('details')
    if (details) details.addEventListener('toggle', schedule)
    view.addEventListener('resize', schedule)
    return () => {
      alive = false
      if (observer) observer.disconnect()
      if (frame !== null) view.cancelAnimationFrame(frame)
      if (details) details.removeEventListener('toggle', schedule)
      view.removeEventListener('resize', schedule)
    }
    // Re-observe after a different window mounts; metrics settle once heights agree.
  }, [mounted, content, renderedKey, metrics, virtual])

  const children = []
  let cursor = 0
  const gap = (from, to) => {
    if (to <= from) return
    children.push(
      <Spacer
        key={`gap-${from}`}
        aria-hidden="true"
        role="presentation"
        style={{
          height: offsets[to] - offsets[from],
          padding: 0,
          margin: 0,
          border: 0,
          listStyle: 'none',
          pointerEvents: 'none',
        }}
      />
    )
  }
  rendered.forEach(index => {
    gap(cursor, index)
    const item = items[index]
    children.push(
      <React.Fragment key={item.id}>
        {renderItem(item, index, {
          ref: node => {
            if (node) nodes.current.set(item.id, node)
            else nodes.current.delete(item.id)
          },
          'data-virtual-index': index,
          'aria-posinset': index + 1,
          'aria-setsize': items.length,
        })}
      </React.Fragment>
    )
    cursor = index + 1
  })
  gap(cursor, items.length)
  return (
    <Container
      {...props}
      ref={container}
      tabIndex={-1}
      style={{ ...props.style, overflowAnchor: 'none' }}
      data-windowed={virtual ? 'true' : undefined}
      onScroll={() => {
        if (
          reveal.current &&
          container.current.scrollTop !== reveal.current.top
        )
          reveal.current = null
        readViewport()
      }}
      onKeyDown={onKeyDown}
      onFocusCapture={event => {
        const row = event.target.closest('[data-virtual-index]')
        if (row && elementContains(container.current, row)) {
          const item = items[Number(row.getAttribute('data-virtual-index'))]
          if (item) setPinned(item.id)
        }
      }}
      onBlurCapture={event => {
        if (!elementContains(container.current, event.relatedTarget))
          setPinned(null)
      }}
    >
      {children}
    </Container>
  )
})

function elementContains(element, target) {
  return Boolean(element && target && element.contains(target))
}

VirtualizedOptions.propTypes = {
  items: PropTypes.arrayOf(PropTypes.object).isRequired,
  renderItem: PropTypes.func.isRequired,
  component: PropTypes.elementType,
  spacerTag: PropTypes.string,
  activeIndex: PropTypes.number,
  onKeyDown: PropTypes.func,
  style: PropTypes.object,
}
export default VirtualizedOptions
