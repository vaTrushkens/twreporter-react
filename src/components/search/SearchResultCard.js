import React, { useState } from 'react'
import PropTypes from 'prop-types'
import { Link } from 'react-router-dom'
import { styled } from 'styled-components'
import get from 'lodash/get'
import {
  colorBrand,
  colorGrayscale,
  colorSupportive,
} from '@twreporter/core/lib/constants/color'
import { replaceGCSUrlOrigin } from '@twreporter/core/lib/utils/storage-url-processor'
import mq from '../../utils/media-query'
import HighlightedText from './HighlightedText'

const Card = styled.article`
  display: flex;
  gap: 24px;
  padding: 24px 0;
  border-bottom: 1px solid ${colorGrayscale.gray300};
  color: ${colorGrayscale.gray900};
  overflow-wrap: anywhere;
  h2 {
    margin: 0 0 12px;
    font-size: 22px;
    line-height: 1.5;
  }
  h2 a {
    color: inherit;
  }
  a:focus-visible {
    outline: 2px solid ${colorBrand.heavy};
    outline-offset: 3px;
  }
  mark {
    background: ${colorSupportive.faded};
    color: ${colorGrayscale.gray900};
  }
  ${mq.mobileOnly`
    flex-direction: column;
    gap: 16px;
  `}
`
const Thumbnail = styled(Link)`
  flex: 0 0 240px;
  align-self: flex-start;
  width: 240px;
  background: ${colorGrayscale.gray100};
  img {
    display: block;
    width: 100%;
    height: 160px;
    object-fit: ${props => (props.$fallback ? 'contain' : 'cover')};
  }
  ${mq.mobileOnly`
    width: 100%;
    flex-basis: auto;
    img { height: auto; aspect-ratio: 3 / 2; }
  `}
`
const Body = styled.div`
  min-width: 0;
  flex: 1;
`
const Subtitle = styled.p`
  margin: 0 0 10px;
  color: ${colorGrayscale.gray800};
  line-height: 1.6;
`
const Excerpt = styled.p`
  margin: 0 0 14px;
  line-height: 1.8;
  color: ${colorGrayscale.gray800};
`
const Metadata = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 8px 16px;
  color: ${colorGrayscale.gray700};
  font-size: 14px;
  line-height: 1.7;
  a {
    color: inherit;
    text-decoration: underline;
  }
`
const FALLBACK_IMAGE = '/asset/logo.png'
const dateFormatter = new Intl.DateTimeFormat('zh-TW', {
  timeZone: 'Asia/Taipei',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

function imageSource(image) {
  const source =
    get(image, 'resized_targets.w400.url') ||
    get(image, 'resizedTargets.w400.url') ||
    get(image, 'resized_targets.mobile.url') ||
    get(image, 'resizedTargets.mobile.url') ||
    get(image, 'url')
  // Images may be public HTTP(S) URLs or same-origin absolute paths, not data/code URLs.
  return typeof source === 'string' && /^(https?:\/\/|\/(?!\/))/.test(source)
    ? replaceGCSUrlOrigin(source)
    : FALLBACK_IMAGE
}

export default function SearchResultCard({ result }) {
  const [failedSource, setFailedSource] = useState(null)
  const source = imageSource(result.image)
  const src = failedSource === source ? FALLBACK_IMAGE : source
  const articleUrl = `/a/${encodeURIComponent(result.slug)}`
  return (
    <Card>
      <Thumbnail
        to={articleUrl}
        tabIndex={-1}
        aria-hidden="true"
        $fallback={src === FALLBACK_IMAGE}
      >
        <img
          src={src}
          alt=""
          width="240"
          height="160"
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setFailedSource(source)}
        />
      </Thumbnail>
      <Body>
        <h2>
          <Link to={articleUrl}>
            <HighlightedText segments={result.highlights.title} />
          </Link>
        </h2>
        {result.subtitle ? (
          <Subtitle>
            <HighlightedText segments={result.highlights.subtitle} />
          </Subtitle>
        ) : null}
        <Excerpt>
          <HighlightedText segments={result.highlights.snippet} />
        </Excerpt>
        <Metadata>
          <time dateTime={result.publishedDate}>
            {dateFormatter.format(new Date(result.publishedDate))}
          </time>
          {result.authors.length ? (
            <span>
              作者：
              {result.authors.map((author, index) => (
                <React.Fragment key={author.id}>
                  {index ? '、' : ''}
                  <Link to={`/author/${encodeURIComponent(author.id)}`}>
                    {author.name}
                  </Link>
                </React.Fragment>
              ))}
            </span>
          ) : (
            <span>作者資料未提供</span>
          )}
          {result.readingMinutes > 0 ? (
            <span>約 {result.readingMinutes} 分鐘閱讀</span>
          ) : null}
        </Metadata>
      </Body>
    </Card>
  )
}

SearchResultCard.propTypes = {
  result: PropTypes.object.isRequired,
}
