const safeSize = value => (Number.isFinite(value) && value > 0 ? value : 40)
const clamp = (value, min, max) => Math.min(max, Math.max(min, value))

/** Prefix offsets for variable-height rows. Unmeasured rows use an estimate;
 * measurements are keyed by stable option IDs, never by a filtered array index.
 */
export function optionOffsets(items, heights = new Map(), estimate = 40) {
  const offsets = [0]
  items.forEach(item => {
    const height = heights.get(item.id)
    offsets.push(offsets[offsets.length - 1] + safeSize(height || estimate))
  })
  return offsets
}

const lowerBound = (offsets, value) => {
  let low = 0
  let high = offsets.length
  while (low < high) {
    const middle = Math.floor((low + high) / 2)
    if (offsets[middle] < value) low = middle + 1
    else high = middle
  }
  return low
}

/** Return a half-open render window. Work is logarithmic in the number of rows. */
export function optionWindow(offsets, scrollTop, viewportHeight, overscan = 3) {
  const count = offsets.length - 1
  if (count <= 0) return { start: 0, end: 0 }
  const height = safeSize(viewportHeight)
  const top = clamp(
    Number.isFinite(scrollTop) ? scrollTop : 0,
    0,
    Math.max(0, offsets[count] - height)
  )
  let first = lowerBound(offsets, top)
  if (offsets[first] !== top) first--
  first = clamp(first, 0, count - 1)
  const last = clamp(lowerBound(offsets, top + height), first + 1, count)
  const extra = Math.max(0, Math.floor(overscan))
  return {
    start: Math.max(0, first - extra),
    end: Math.min(count, last + extra),
  }
}

/** Minimal scroll adjustment that exposes a row; oversized rows align at top. */
export function optionScrollTop(offsets, index, scrollTop, viewportHeight) {
  const count = offsets.length - 1
  if (index < 0 || index >= count) return scrollTop
  const height = safeSize(viewportHeight)
  const start = offsets[index]
  const end = offsets[index + 1]
  let next = scrollTop
  if (start < scrollTop || end - start > height) next = start
  else if (end > scrollTop + height) next = end - height
  return clamp(next, 0, Math.max(0, offsets[count] - height))
}
