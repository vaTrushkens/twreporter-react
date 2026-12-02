import React from 'react'
import PropTypes from 'prop-types'

// API segments are plain text. Never interpret result text or queries as HTML.
export default function HighlightedText({ segments }) {
  return segments.map((segment, index) =>
    segment.match ? (
      <mark key={index}>{segment.text}</mark>
    ) : (
      <React.Fragment key={index}>{segment.text}</React.Fragment>
    )
  )
}

HighlightedText.propTypes = {
  segments: PropTypes.arrayOf(
    PropTypes.shape({
      text: PropTypes.string.isRequired,
      match: PropTypes.bool.isRequired,
    })
  ).isRequired,
}
