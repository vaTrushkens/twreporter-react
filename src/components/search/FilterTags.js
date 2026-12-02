import React from 'react'
import PropTypes from 'prop-types'
import FacetFilter from './FacetFilter'

export default function FilterTags({ facets, selected, onChange }) {
  return (
    <FacetFilter
      field="tags"
      facets={facets}
      selected={selected}
      onChange={onChange}
      searchable
    />
  )
}
FilterTags.propTypes = {
  facets: PropTypes.object,
  selected: PropTypes.arrayOf(PropTypes.string).isRequired,
  onChange: PropTypes.func.isRequired,
}
