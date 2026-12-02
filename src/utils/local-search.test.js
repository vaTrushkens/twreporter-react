/* global describe, it */
import assert from 'assert'
import fixturePosts from '../mock-data/posts.json'
import {
  createLocalSearchIndex,
  highlightSearchText,
  searchLocalIndex,
} from './local-search'

const NOW = Date.parse('2026-12-02T04:00:00Z')
const entity = id => ({ id, name: `Name ${id}` })
const post = (id, overrides = {}) => ({
  id,
  slug: `slug-${id}`,
  state: 'published',
  title: `Title ${id}`,
  subtitle: '',
  content: { html: '<p>Body text</p>' },
  style: 'article',
  published_date: '2026-12-01T00:00:00Z',
  category_set: [{ category: entity('politics') }],
  writers: [entity('writer1')],
  tags: [entity('tag1')],
  ...overrides,
})
const run = (posts, params = {}, now = NOW) =>
  searchLocalIndex(createLocalSearchIndex(posts), params, { now })
const ids = result => result.records.map(item => item.id)
const count = (result, field, id) =>
  result.facets[field].find(value => value.id === id)?.count

function freezeDeep(value) {
  if (value && typeof value === 'object') {
    Object.freeze(value)
    Object.values(value).forEach(freezeDeep)
  }
  return value
}

describe('Local demo search', () => {
  it('indexes only published posts with IDs and slugs and deduplicates by ID', () => {
    const index = createLocalSearchIndex([
      null,
      {},
      post('a'),
      post('a', { title: 'duplicate' }),
      post('draft', { state: 'draft' }),
      post('archived', { state: 'archived' }),
      post('', {}),
      post('missing', { slug: '' }),
    ])
    assert.strictEqual(index.length, 1)
    assert.strictEqual(index[0].title, 'Title a')
    assert.deepStrictEqual(createLocalSearchIndex(null), [])
  })

  it('supports the real mock archive without changing its source data', () => {
    const before = JSON.stringify(fixturePosts)
    const index = createLocalSearchIndex(fixturePosts)
    const result = searchLocalIndex(index, {}, { now: NOW })
    assert(index.length > 100)
    assert(result.meta.total > 100)
    assert.strictEqual(result.records.length, 10)
    const queryResult = searchLocalIndex(index, { q: '台灣' }, { now: NOW })
    assert(queryResult.meta.total > 0)
    assert.strictEqual(JSON.stringify(fixturePosts), before)
    assert.strictEqual(result.meta.popularityAvailable, false)
    assert(result.records.every(record => record.views === null))
  })

  it('matches title, subtitle and body independently', () => {
    const articles = [
      post('title', { title: 'Climate' }),
      post('subtitle', { subtitle: 'Climate' }),
      post('body', { content: { html: '<p>Climate</p>' } }),
      post('none'),
    ]
    assert.deepStrictEqual(ids(run(articles, { q: 'climate' })), [
      'title',
      'subtitle',
      'body',
    ])
  })

  it('matches brief text and descriptions', () => {
    const articles = [
      post('brief', { brief: '<p>special</p>' }),
      post('description', { og_description: 'special' }),
    ]
    assert.strictEqual(run(articles, { q: 'special' }).meta.total, 2)
  })

  it('requires all query terms even when they occur in different fields', () => {
    const articles = [
      post('both', { title: 'climate', subtitle: 'policy' }),
      post('one', { title: 'climate' }),
    ]
    assert.deepStrictEqual(ids(run(articles, { q: 'climate policy' })), [
      'both',
    ])
  })

  it('matches phrases in order and does not join across fields', () => {
    const articles = [
      post('phrase', { title: 'New <em>York</em> policy' }),
      post('reversed', { title: 'York New policy' }),
      post('split', { title: 'New', subtitle: 'York policy' }),
    ]
    assert.deepStrictEqual(ids(run(articles, { q: '"new york" policy' })), [
      'phrase',
    ])
    assert.strictEqual(run(articles, { q: 'new york' }).meta.total, 3)
  })

  it('supports Chinese substrings, Cyrillic and regex punctuation literally', () => {
    const articles = [
      post('a', { title: '台灣政策 Привет C++ (a.b)' }),
      post('b', { title: 'other' }),
    ]
    ;['台灣', 'ПРИВЕТ', 'C++', '(a.b)'].forEach(q => {
      assert.deepStrictEqual(ids(run(articles, { q })), ['a'])
    })
  })

  it('handles empty quotes, repeated terms and unfinished quotes predictably', () => {
    const articles = [post('a', { title: 'climate' }), post('b')]
    assert.strictEqual(run(articles, { q: '""' }).meta.total, 2)
    assert.deepStrictEqual(
      run(articles, { q: 'climate climate' }),
      run(articles, { q: 'climate' })
    )
    assert.deepStrictEqual(ids(run(articles, { q: '"climate' })), ['a'])
  })

  it('caps keyword repetition below a title match', () => {
    const articles = [
      post('title', { title: 'keyword' }),
      post('body', { content: 'keyword '.repeat(100) }),
    ]
    assert.deepStrictEqual(ids(run(articles, { q: 'keyword' })), [
      'title',
      'body',
    ])
  })

  it('does not search URLs, scripts, author names or unpublished content', () => {
    const articles = [
      post('a', {
        title: 'ordinary',
        writers: [{ id: 'author', name: 'secret' }],
        content: {
          html: '<script>secret</script><p><a href="secret">ordinary</a></p>',
        },
      }),
      post('draft', { state: 'draft', title: 'secret' }),
    ]
    assert.strictEqual(run(articles, { q: 'secret' }).meta.total, 0)
  })

  it('combines filter groups with AND and choices within a group with OR', () => {
    const articles = [
      post('a'),
      post('b', { writers: [entity('writer2')] }),
      post('c', { category_set: [{ category: entity('culture') }] }),
    ]
    assert.deepStrictEqual(
      ids(
        run(articles, {
          categories: ['politics'],
          authors: ['writer1', 'writer2'],
        })
      ),
      ['a', 'b']
    )
    assert.deepStrictEqual(
      ids(run(articles, { categories: ['politics'], authors: ['writer2'] })),
      ['b']
    )
  })

  it('uses OR for multiple tags and counts a multi-tag article only once', () => {
    const articles = [
      post('a', { tags: [entity('x'), entity('y'), entity('x')] }),
      post('b', { tags: [entity('y')] }),
    ]
    const result = run(articles, { tags: ['x', 'y'] })
    assert.strictEqual(result.meta.total, 2)
    assert.strictEqual(count(result, 'tags', 'x'), 1)
    assert.strictEqual(count(result, 'tags', 'y'), 2)
  })

  it('uses category_set over legacy categories, and supports a legacy fallback', () => {
    const index = createLocalSearchIndex([
      post('a', { categories: [entity('legacy')] }),
      post('b', { category_set: [], categories: [entity('legacy')] }),
    ])
    assert.deepStrictEqual(
      ids(searchLocalIndex(index, { categories: ['legacy'] }, { now: NOW })),
      ['b']
    )
  })

  it('limits author facets to writers, not photographers or designers', () => {
    const result = run([
      post('a', {
        photographers: [entity('photo-author')],
        designers: [entity('designer')],
      }),
    ])
    assert.deepStrictEqual(result.facets.authors.map(author => author.id), [
      'writer1',
    ])
    assert.strictEqual(run([post('a')], { authors: ['missing'] }).meta.total, 0)
  })

  it('maps photo style without assuming interactive means infographic', () => {
    const articles = [
      post('photo', { style: 'article:v2:photo' }),
      post('interactive', { style: 'interactive' }),
      post('infographic', { search_type: 'infographic' }),
      post('unknown', { search_type: 'invalid' }),
    ]
    assert.deepStrictEqual(ids(run(articles, { types: ['photo'] })), ['photo'])
    assert.deepStrictEqual(ids(run(articles, { types: ['infographic'] })), [
      'infographic',
    ])
    assert.deepStrictEqual(ids(run(articles, { types: ['article'] })), [
      'interactive',
      'unknown',
    ])
  })

  it('computes disjunctive facets over the full filtered set before pagination', () => {
    const articles = Array.from({ length: 25 }, (_, i) =>
      post(`id-${String(i).padStart(2, '0')}`, {
        writers: [entity(i < 15 ? 'a' : 'b')],
      })
    )
    const result = run(articles, { authors: ['a'] })
    assert.strictEqual(result.records.length, 10)
    assert.strictEqual(result.meta.total, 15)
    assert.strictEqual(count(result, 'authors', 'a'), 15)
    assert.strictEqual(count(result, 'authors', 'b'), 10)
    assert.strictEqual(count(result, 'categories', 'politics'), 15)
    assert.deepStrictEqual(
      run(articles, { authors: ['a'], page: 2 }).facets,
      result.facets
    )
  })

  it('retains selected zero-count values and respects other groups and text queries', () => {
    const result = run([post('a', { title: 'keyword' }), post('b')], {
      q: 'keyword',
      authors: ['missing'],
    })
    assert.strictEqual(result.meta.total, 0)
    assert.strictEqual(count(result, 'authors', 'missing'), 0)
    assert.strictEqual(count(result, 'authors', 'writer1'), 1)
    assert.strictEqual(result.facets.categories.length, 0)
  })

  it('provides stable pagination and an empty out-of-range page with the true total', () => {
    const articles = Array.from({ length: 23 }, (_, i) =>
      post(String(i).padStart(2, '0'))
    )
    const pages = [1, 2, 3].map(page => run([...articles].reverse(), { page }))
    assert.deepStrictEqual(pages.map(page => page.records.length), [10, 10, 3])
    assert.strictEqual(new Set(pages.flatMap(ids)).size, 23)
    assert.strictEqual(pages[0].meta.totalPages, 3)
    const beyond = run(articles, { page: Number.MAX_SAFE_INTEGER })
    assert.strictEqual(beyond.records.length, 0)
    assert.strictEqual(beyond.meta.total, 23)
    assert.strictEqual(run([], {}).meta.totalPages, 0)
  })

  it('sorts by date in either direction with deterministic ID tie breaks', () => {
    const articles = [
      post('b'),
      post('a'),
      post('old', { published_date: '2020-01-01T00:00:00Z' }),
    ]
    assert.deepStrictEqual(ids(run(articles, { sort: 'newest' })), [
      'a',
      'b',
      'old',
    ])
    assert.deepStrictEqual(ids(run(articles, { sort: 'oldest' })), [
      'old',
      'a',
      'b',
    ])
  })

  it('sorts known demo views ahead of unknown values, without inventing counts', () => {
    const articles = [
      post('missing'),
      post('zero', { view_count: 0 }),
      post('high', { view_count: 100 }),
      post('invalid', { view_count: -1 }),
    ]
    const result = run(articles, { sort: 'popular' })
    assert.deepStrictEqual(ids(result), ['high', 'zero', 'invalid', 'missing'])
    assert.strictEqual(result.records[2].views, null)
    assert.strictEqual(result.meta.popularityAvailable, true)
    assert.strictEqual(
      run([post('a')], { sort: 'popular' }).meta.popularityAvailable,
      false
    )
  })

  it('sorts approximate reading duration in either direction', () => {
    const articles = [
      post('long', { content: '台'.repeat(801) }),
      post('short', { content: '台' }),
    ]
    assert.deepStrictEqual(ids(run(articles, { sort: 'reading-time-asc' })), [
      'short',
      'long',
    ])
    assert.deepStrictEqual(ids(run(articles, { sort: 'reading-time-desc' })), [
      'long',
      'short',
    ])
    assert.strictEqual(run(articles).meta.readingTimeEstimated, true)
  })

  it('includes both absolute dates using Taipei midnight boundaries', () => {
    const articles = [
      post('before', { published_date: '2026-11-30T15:59:59.999Z' }),
      post('start', { published_date: '2026-11-30T16:00:00Z' }),
      post('end', { published_date: '2026-12-01T15:59:59.999Z' }),
      post('after', { published_date: '2026-12-01T16:00:00Z' }),
    ]
    assert.deepStrictEqual(
      ids(run(articles, { from: '2026-12-01', to: '2026-12-01' })),
      ['end', 'start']
    )
  })

  it('supports open-ended date filters', () => {
    const articles = [
      post('old', { published_date: '2020-01-01T00:00:00Z' }),
      post('new'),
    ]
    assert.deepStrictEqual(ids(run(articles, { from: '2026-01-01' })), ['new'])
    assert.deepStrictEqual(ids(run(articles, { to: '2020-01-01' })), ['old'])
  })

  it('excludes invalid and future publication dates from results and facets', () => {
    const articles = [
      post('valid'),
      post('invalid', { published_date: 'invalid' }),
      post('future', { published_date: '2027-01-01T00:00:00Z' }),
    ]
    const result = run(articles)
    assert.deepStrictEqual(ids(result), ['valid'])
    assert.strictEqual(count(result, 'authors', 'writer1'), 1)
  })

  it('resolves day as today in Taipei up to the injected current time', () => {
    const articles = [
      post('before', { published_date: '2026-12-01T15:59:59.999Z' }),
      post('start', { published_date: '2026-12-01T16:00:00Z' }),
      post('now', { published_date: new Date(NOW).toISOString() }),
      post('future', { published_date: new Date(NOW + 1).toISOString() }),
    ]
    assert.deepStrictEqual(ids(run(articles, { datePreset: 'day' })), [
      'now',
      'start',
    ])
  })

  it('resolves week as today and six preceding calendar days', () => {
    const articles = [
      post('before', { published_date: '2026-11-25T15:59:59.999Z' }),
      post('start', { published_date: '2026-11-25T16:00:00Z' }),
    ]
    assert.deepStrictEqual(ids(run(articles, { datePreset: 'week' })), [
      'start',
    ])
  })

  it('clamps month ranges to the last valid day of the preceding month', () => {
    const now = Date.parse('2026-03-31T04:00:00Z')
    const articles = [
      post('before', { published_date: '2026-02-27T15:59:59.999Z' }),
      post('start', { published_date: '2026-02-27T16:00:00Z' }),
    ]
    assert.deepStrictEqual(ids(run(articles, { datePreset: 'month' }, now)), [
      'start',
    ])
  })

  it('clamps a leap-day year range to February 28', () => {
    const now = Date.parse('2024-02-29T04:00:00Z')
    const articles = [
      post('before', { published_date: '2023-02-27T15:59:59.999Z' }),
      post('start', { published_date: '2023-02-27T16:00:00Z' }),
    ]
    assert.deepStrictEqual(ids(run(articles, { datePreset: 'year' }, now)), [
      'start',
    ])
  })

  it('rejects a non-finite injected clock', () => {
    assert.throws(() => run([], {}, NaN), TypeError)
  })

  it('returns card data without leaking the full body or internal scores', () => {
    const result = run([
      post('a', {
        hero_image: { resized_targets: { mobile: { url: '/image.jpg' } } },
      }),
    ])
    const card = result.records[0]
    assert.strictEqual(card.body, undefined)
    assert.strictEqual(card.score, undefined)
    assert.deepStrictEqual(card.authors, [entity('writer1')])
    assert.strictEqual(card.image.resized_targets.mobile.url, '/image.jpg')
    assert.strictEqual(result.meta.demo, true)
    assert.strictEqual(result.meta.timezone, 'Asia/Taipei')
  })

  it('creates a bounded snippet around a distant body match', () => {
    const result = run(
      [
        post('a', {
          content: 'ordinary '.repeat(100) + 'needle ' + 'tail '.repeat(100),
        }),
      ],
      { q: 'needle' }
    )
    const snippet = result.records[0].snippet
    assert(snippet.includes('needle'))
    assert(snippet.startsWith('…'))
    assert(snippet.endsWith('…'))
    assert(Array.from(snippet).length <= 222)
    assert(
      result.records[0].highlights.snippet.some(
        segment => segment.match && segment.text === 'needle'
      )
    )
  })

  it('keeps a full maximum-length phrase in the highlighted snippet', () => {
    const phrase = '台'.repeat(200)
    const result = run(
      [
        post('a', {
          content: 'prefix '.repeat(50) + phrase + ' tail'.repeat(50),
        }),
      ],
      { q: phrase }
    )
    const card = result.records[0]
    assert(card.snippet.includes(phrase))
    assert(Array.from(card.snippet).length <= 222)
    assert(
      card.highlights.snippet.some(
        segment => segment.match && segment.text === phrase
      )
    )
  })

  it('uses matching description text when the body does not contain the term', () => {
    const result = run(
      [post('a', { og_description: 'specific needle description' })],
      { q: 'needle' }
    )
    const card = result.records[0]
    assert(card.snippet.includes('needle'))
    assert(
      card.highlights.description.some(
        segment => segment.match && segment.text === 'needle'
      )
    )
  })

  it('does not split emoji at snippet boundaries', () => {
    const result = run(
      [post('a', { content: '🌏'.repeat(100) + 'needle' + '🌏'.repeat(300) })],
      { q: 'needle' }
    )
    const snippet = result.records[0].snippet
    assert(
      !Array.from(snippet).some(
        character => character.length === 1 && /[\ud800-\udfff]/.test(character)
      )
    )
  })

  it('does not mutate frozen fixtures/index and isolates returned card objects', () => {
    const articles = freezeDeep([
      post('a', { hero_image: { url: '/image.jpg' } }),
    ])
    const index = freezeDeep(createLocalSearchIndex(articles))
    const result = searchLocalIndex(index, {}, { now: NOW })
    result.records[0].authors[0].name = 'changed'
    result.records[0].image.url = '/changed.jpg'
    assert.strictEqual(index[0].authors[0].name, 'Name writer1')
    assert.strictEqual(articles[0].hero_image.url, '/image.jpg')
  })
})

describe('Safe search highlight segments', () => {
  it('preserves original text and case while matching terms and phrases', () => {
    const source = 'New York and NEW YORK; 台灣'
    const segments = highlightSearchText(source, '"new york" 台灣')
    assert.strictEqual(segments.map(segment => segment.text).join(''), source)
    assert.deepStrictEqual(
      segments.filter(segment => segment.match).map(segment => segment.text),
      ['New York', 'NEW YORK', '台灣']
    )
  })

  it('merges overlapping matches and treats regex operators literally', () => {
    assert.deepStrictEqual(highlightSearchText('abcde', 'abc bcd'), [
      { text: 'abcd', match: true },
      { text: 'e', match: false },
    ])
    assert.deepStrictEqual(highlightSearchText('C++ and C', 'C++')[0], {
      text: 'C++',
      match: true,
    })
  })

  it('handles non-BMP text and case folding without corrupting offsets', () => {
    const source = '🌏 İ climate 🌏'
    const segments = highlightSearchText(source, 'climate')
    assert.strictEqual(segments.map(segment => segment.text).join(''), source)
    assert.deepStrictEqual(segments.find(segment => segment.match), {
      text: 'climate',
      match: true,
    })
  })

  it('never generates markup from a query or a source string', () => {
    const source = '<img src=x onerror=alert(1)> & keyword'
    const segments = highlightSearchText(source, 'keyword')
    assert.strictEqual(segments.map(segment => segment.text).join(''), source)
    assert(
      segments.every(
        segment =>
          typeof segment.text === 'string' && typeof segment.match === 'boolean'
      )
    )
  })

  it('returns a single unmarked segment for empty and unmatched queries', () => {
    assert.deepStrictEqual(highlightSearchText('source', ''), [
      { text: 'source', match: false },
    ])
    assert.deepStrictEqual(highlightSearchText('source', 'missing'), [
      { text: 'source', match: false },
    ])
    assert.deepStrictEqual(highlightSearchText(null, 'word'), [
      { text: '', match: false },
    ])
  })
})
