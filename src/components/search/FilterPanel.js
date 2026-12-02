import React from 'react'
import PropTypes from 'prop-types'
import { styled } from 'styled-components'
import {
  colorBrand,
  colorGrayscale,
} from '@twreporter/core/lib/constants/color'
import FacetFilter from './FacetFilter'
import FilterTags from './FilterTags'
import DateRangePicker from './DateRangePicker'
import { countActiveFilters } from './filter-options'
import useSearchDisclosure from '../../hooks/use-search-disclosure'

const Panel = styled.details`
  padding: 16px;
  border: 1px solid ${colorGrayscale.gray300};
  border-radius: 4px;
  background: ${colorGrayscale.white};
  summary {
    font-size: 18px;
    font-weight: bold;
    cursor: pointer;
  }
  summary:focus-visible {
    outline: 2px solid ${colorBrand.heavy};
    outline-offset: 3px;
  }
  > div {
    padding-top: 20px;
  }
  p {
    font-size: 14px;
    line-height: 1.6;
  }
`

export default function FilterPanel({
  params,
  facets,
  status,
  onChange,
  apiOrigin,
}) {
  const count = countActiveFilters(params)
  const disclosure = useSearchDisclosure()
  return (
    <aside aria-label="文章篩選">
      {/* Native disclosure works without JS, in SSR and on mobile; no modal/focus trap. */}
      <Panel ref={disclosure} open>
        <summary>篩選文章{count ? `（${count}）` : ''}</summary>
        <div>
          <p>
            不同組條件需同時符合，同組任一項符合即可。括號為符合其他條件的篇數。
          </p>
          {status === 'failed' && facets ? (
            <p role="status">以下為先前載入的篩選統計。</p>
          ) : null}
          {!facets ? (
            <p role="status">篩選統計尚未載入，已選條件仍可移除。</p>
          ) : null}
          <FacetFilter
            field="categories"
            facets={facets}
            selected={params.categories}
            onChange={categories => onChange({ categories })}
          />
          <FacetFilter
            field="authors"
            facets={facets}
            selected={params.authors}
            onChange={authors => onChange({ authors })}
            searchable
          />
          <FilterTags
            apiOrigin={apiOrigin}
            facets={facets}
            selected={params.tags}
            onChange={tags => onChange({ tags })}
          />
          <FacetFilter
            field="types"
            facets={facets}
            selected={params.types}
            onChange={types => onChange({ types })}
          />
          <DateRangePicker params={params} onChange={onChange} />
        </div>
      </Panel>
    </aside>
  )
}
FilterPanel.propTypes = {
  params: PropTypes.object.isRequired,
  facets: PropTypes.object,
  status: PropTypes.oneOf(['idle', 'loading', 'succeeded', 'failed'])
    .isRequired,
  onChange: PropTypes.func.isRequired,
  apiOrigin: PropTypes.string,
}
