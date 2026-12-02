import React from 'react'
import PropTypes from 'prop-types'
import { Link } from 'react-router-dom'
import { styled } from 'styled-components'
import {
  colorBrand,
  colorGrayscale,
} from '@twreporter/core/lib/constants/color'
import { serializeSearchQuery } from '../../utils/search-query'

const Navigation = styled.nav`
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  align-items: center;
  gap: 16px;
  margin: 32px 0;
  color: ${colorGrayscale.gray800};
  a {
    padding: 10px;
    color: ${colorBrand.heavy};
    text-decoration: underline;
  }
  a:focus-visible {
    outline: 2px solid ${colorBrand.heavy};
    outline-offset: 2px;
  }
`

// Real links work with keyboards and expose page URLs in SSR without JS handlers.
export default function SearchPagination({ params, totalPages, onNavigate }) {
  if (!totalPages || (totalPages === 1 && params.page === 1)) return null
  const prepareNavigation = page => event => {
    // Modified clicks open another tab/window: leave this page's focus untouched.
    if (
      onNavigate &&
      !event.defaultPrevented &&
      event.button === 0 &&
      !event.metaKey &&
      !event.ctrlKey &&
      !event.shiftKey &&
      !event.altKey
    )
      onNavigate(page)
  }
  const toPage = page => ({
    pathname: '/search',
    search: serializeSearchQuery({ ...params, page }),
  })
  if (params.page > totalPages) {
    return (
      <Navigation aria-label="搜尋結果分頁">
        <Link to={toPage(1)} onClick={prepareNavigation(1)}>
          回到第一頁
        </Link>
      </Navigation>
    )
  }
  return (
    <Navigation aria-label="搜尋結果分頁">
      {params.page > 1 ? (
        <Link
          to={toPage(params.page - 1)}
          rel="prev"
          onClick={prepareNavigation(params.page - 1)}
        >
          上一頁
        </Link>
      ) : null}
      <span>
        第 {params.page} 頁，共 {totalPages} 頁
      </span>
      {params.page < totalPages ? (
        <Link
          to={toPage(params.page + 1)}
          rel="next"
          onClick={prepareNavigation(params.page + 1)}
        >
          下一頁
        </Link>
      ) : null}
    </Navigation>
  )
}

SearchPagination.propTypes = {
  params: PropTypes.object.isRequired,
  totalPages: PropTypes.number.isRequired,
  onNavigate: PropTypes.func,
}
