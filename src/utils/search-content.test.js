/* global describe, it */
import assert from 'assert'
import {
  estimateReadingMinutes,
  extractArticleText,
  extractHtmlText,
} from './search-content'

describe('Search content extraction', () => {
  it('decodes entities, joins inline text and separates block boundaries', () => {
    assert.strictEqual(
      extractHtmlText(
        '<p>cli<strong>mate</strong> &amp; 台灣</p><p>next<br>line</p>'
      ),
      'climate & 台灣 next line'
    )
  })

  it('does not index script/style/embed contents, comments or attributes', () => {
    const html =
      '<p data-secret="attribute">visible</p><!-- comment -->' +
      '<script>scriptsecret</script><style>stylesecret</style>' +
      '<iframe src="https://example.invalid">framesecret</iframe>' +
      '<template>templatesecret</template><noscript>noscriptsecret</noscript>' +
      '<img src="https://example.invalid/imagesecret" alt="altsecret">'
    assert.strictEqual(extractHtmlText(html), 'visible')
  })

  it('does not index hidden elements', () => {
    assert.strictEqual(
      extractHtmlText(
        '<p hidden>secret</p><p aria-hidden="true">secret</p><p>visible</p>'
      ),
      'visible'
    )
  })

  it('handles malformed markup and non-string input without executing anything', () => {
    assert.strictEqual(extractHtmlText('<p>hello <b>world'), 'hello world')
    ;[null, undefined, 7, {}, []].forEach(value => {
      assert.strictEqual(extractHtmlText(value), '')
    })
  })

  it('returns decoded text as data, not HTML to insert into the page', () => {
    assert.strictEqual(
      extractHtmlText('&lt;script&gt;example&lt;/script&gt;'),
      '<script>example</script>'
    )
  })

  it('prefers structured text over its duplicate HTML representation', () => {
    assert.strictEqual(
      extractArticleText({
        api_data: [{ type: 'unstyled', content: ['<b>structured</b>'] }],
        html: '<p>duplicated html</p>',
      }),
      'structured'
    )
  })

  it('reads known text, list and annotation blocks', () => {
    const types = [
      'unstyled',
      'header-one',
      'header-two',
      'header-three',
      'header-four',
      'blockquote',
      'ordered-list-item',
      'unordered-list-item',
      'annotation',
    ]
    assert.strictEqual(
      extractArticleText(
        types.map(type => ({ type, content: ['one', 'two'] }))
      ),
      Array(types.length)
        .fill('one two')
        .join(' ')
    )
  })

  it('reads captions, quotes and infobox text without indexing editor metadata', () => {
    const blocks = [
      { type: 'image', content: [{ description: 'image', url: 'urlsecret' }] },
      { type: 'slideshow', content: [{ description: 'slide' }] },
      { type: 'imagediff', content: [{ description: 'diff' }] },
      {
        type: 'youtube',
        content: [{ description: 'video', youtubeId: 'idsecret' }],
      },
      { type: 'quoteby', content: [{ quote: 'quote', quoteBy: 'speaker' }] },
      {
        type: 'infobox',
        content: [
          {
            title: 'box',
            body: '<p>body</p>',
            draftRawObj: { text: 'editorsecret' },
          },
        ],
      },
      {
        type: 'embeddedcode',
        content: [{ caption: 'caption', embeddedCode: '<p>embedsecret</p>' }],
      },
    ]
    assert.strictEqual(
      extractArticleText(blocks),
      'image slide diff video quote speaker box body caption'
    )
  })

  it('falls back to HTML for empty or unsupported structured content', () => {
    assert.strictEqual(
      extractArticleText({ api_data: [], html: '<p>fallback</p>' }),
      'fallback'
    )
    assert.strictEqual(
      extractArticleText({
        api_data: [{ type: 'unknown', content: ['ignored'] }],
        html: '<p>fallback</p>',
      }),
      'fallback'
    )
  })

  it('ignores malformed blocks and supports string content', () => {
    assert.strictEqual(
      extractArticleText([null, {}, { type: 'unstyled', content: [null, {}] }]),
      ''
    )
    assert.strictEqual(extractArticleText('<p>text</p>'), 'text')
    assert.strictEqual(extractArticleText(null), '')
  })

  it('estimates mixed Han characters and other words without counting punctuation', () => {
    assert.strictEqual(estimateReadingMinutes(''), 0)
    assert.strictEqual(estimateReadingMinutes('!? 🌏'), 0)
    assert.strictEqual(estimateReadingMinutes(null), 0)
    assert.strictEqual(estimateReadingMinutes('台'.repeat(400)), 1)
    assert.strictEqual(estimateReadingMinutes('台'.repeat(401)), 2)
    assert.strictEqual(estimateReadingMinutes('word '.repeat(200)), 1)
    assert.strictEqual(estimateReadingMinutes('слово '.repeat(201)), 2)
    assert.strictEqual(
      estimateReadingMinutes('台'.repeat(200) + ' word'.repeat(100)),
      1
    )
    assert.strictEqual(
      estimateReadingMinutes('台'.repeat(201) + ' word'.repeat(100)),
      2
    )
  })
})
