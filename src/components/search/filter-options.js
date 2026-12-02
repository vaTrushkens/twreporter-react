import { SEARCH_CONTENT_TYPES } from '../../constants/search'

export const FACET_LABELS = {
  categories: '分類',
  authors: '作者',
  tags: '標籤',
  types: '內容類型',
}
export const TYPE_LABELS = {
  article: '文字報導',
  photo: '攝影報導',
  infographic: '資訊圖表',
}
export const PERIOD_LABELS = {
  day: '今天',
  week: '最近一週',
  month: '最近一個月',
  year: '最近一年',
}

/** Keep selected IDs removable even when absent from the current API facets.
 * Unknown counts during loading are null, not fabricated zeroes. API facet counts
 * already exclude their own group's filter: never recompute them from 10 cards.
 */
export function getFacetOptions(field, facets, selected) {
  const values = new Map(
    ((facets && facets[field]) || []).map(value => [value.id, value])
  )
  const ids = field === 'types' ? SEARCH_CONTENT_TYPES : []
  ids.concat(selected).forEach(id => {
    if (!values.has(id))
      values.set(id, { id, name: id, count: facets ? 0 : null })
  })
  return Array.from(values.values()).map(value => ({
    ...value,
    name: field === 'types' ? TYPE_LABELS[value.id] || value.name : value.name,
  }))
}

export function countActiveFilters(params) {
  return (
    Object.keys(FACET_LABELS).reduce(
      (count, field) => count + params[field].length,
      0
    ) + (params.datePreset || params.from || params.to ? 1 : 0)
  )
}
