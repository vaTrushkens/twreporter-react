import DOMPurify from 'isomorphic-dompurify'

const BLOCK_TAGS = new Set([
  'P',
  'DIV',
  'BR',
  'LI',
  'UL',
  'OL',
  'H1',
  'H2',
  'H3',
  'H4',
  'H5',
  'H6',
  'BLOCKQUOTE',
  'SECTION',
  'ARTICLE',
  'TABLE',
  'TR',
  'TD',
  'TH',
  'FIGCAPTION',
])
const IGNORED_TAGS = new Set([
  'SCRIPT',
  'STYLE',
  'TEMPLATE',
  'NOSCRIPT',
  'IFRAME',
  'OBJECT',
  'SVG',
])
const TEXT_BLOCKS = new Set([
  'unstyled',
  'header-one',
  'header-two',
  'header-three',
  'header-four',
  'blockquote',
  'ordered-list-item',
  'unordered-list-item',
  'annotation',
])
const CAPTION_BLOCKS = new Set(['image', 'slideshow', 'imagediff', 'youtube'])

const cleanWhitespace = text => text.replace(/\s+/g, ' ').trim()

/**
 * Extract plain text using the existing sanitizer's inert DOM, without evaluating
 * scripts or loading embedded resources. Block boundaries separate words; inline
 * markup does not. This does not model external CSS or hidden responsive layouts.
 * Returned text is data, not safe HTML: render it as React text, never innerHTML.
 *
 * @param {string} html Article HTML or inline markup.
 * @returns {string} Decoded, whitespace-normalized text.
 */
export function extractHtmlText(html) {
  if (typeof html !== 'string' || !html) return ''
  const fragment = DOMPurify.sanitize(html, { RETURN_DOM_FRAGMENT: true })
  const visit = node => {
    if (node.nodeType === 3) return node.textContent
    if (node.nodeType !== 1 && node.nodeType !== 11) return ''
    if (
      IGNORED_TAGS.has(node.nodeName) ||
      (node.nodeType === 1 &&
        (node.hasAttribute('hidden') ||
          node.getAttribute('aria-hidden') === 'true'))
    )
      return ''
    const text = Array.from(node.childNodes)
      .map(visit)
      .join('')
    return BLOCK_TAGS.has(node.nodeName) ? ` ${text} ` : text
  }
  return cleanWhitespace(visit(fragment))
}

function extractBlocks(blocks) {
  return blocks
    .map(block => {
      if (!block || !Array.isArray(block.content)) return ''
      const { type, content } = block
      if (TEXT_BLOCKS.has(type)) return content.map(extractHtmlText).join(' ')
      return content
        .map(item => {
          if (!item || typeof item !== 'object') return ''
          if (CAPTION_BLOCKS.has(type)) return extractHtmlText(item.description)
          if (type === 'embeddedcode') return extractHtmlText(item.caption)
          if (type === 'quoteby') {
            return [item.quote, item.quoteBy].map(extractHtmlText).join(' ')
          }
          if (type === 'infobox') {
            return [item.title, item.body].map(extractHtmlText).join(' ')
          }
          return ''
        })
        .join(' ')
    })
    .join(' ')
}

/**
 * Prefer supported api_data blocks over duplicate HTML. Fall back to HTML if no
 * supported text was extracted. Only known visible fields are indexed, never
 * arbitrary object values (image URLs, embed code, IDs or editor metadata).
 *
 * @param {Object|string} content Existing article content/brief representation.
 * @returns {string}
 */
export function extractArticleText(content) {
  if (typeof content === 'string') return extractHtmlText(content)
  if (!content || typeof content !== 'object') return ''
  const blocks = Array.isArray(content) ? content : content.api_data
  const text = Array.isArray(blocks)
    ? cleanWhitespace(extractBlocks(blocks))
    : ''
  return text || extractHtmlText(content.html)
}

/**
 * Demonstration estimate, not measured reading duration: 400 Han characters/min
 * plus 200 other letter/number words/min. Punctuation alone has no reading time.
 */
export function estimateReadingMinutes(text) {
  if (typeof text !== 'string') return 0
  const han = text.match(/\p{Script=Han}/gu) || []
  const otherWords =
    text.replace(/\p{Script=Han}/gu, ' ').match(/[\p{L}\p{N}]+/gu) || []
  return Math.ceil(han.length / 400 + otherWords.length / 200)
}
