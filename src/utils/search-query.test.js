/* global describe, it */
import assert from 'assert'
import {
  SEARCH_CONTENT_TYPES,
  SEARCH_DATE_PRESETS,
  SEARCH_FILTER_ID_MAX_LENGTH,
  SEARCH_FILTER_MAX_VALUES,
  SEARCH_PAGE_SIZE,
  SEARCH_QUERY_MAX_LENGTH,
  SEARCH_SORTS,
  SEARCH_URL_MAX_LENGTH,
} from '../constants/search'
import {
  getSearchCacheKey,
  normalizeSearchParams,
  parseSearchQuery,
  serializeSearchQuery,
  updateSearchParams,
} from './search-query'

const defaults = () => ({
  q: '',
  categories: [],
  authors: [],
  tags: [],
  types: [],
  datePreset: '',
  from: '',
  to: '',
  sort: 'relevance',
  page: 1,
})

describe('Search query contract', () => {
  it('uses 10 results per page and fresh defaults without browser globals', () => {
    assert.strictEqual(SEARCH_PAGE_SIZE, 10)
    assert.deepStrictEqual(parseSearchQuery(), defaults())
    const params = normalizeSearchParams()
    params.authors.push('changed')
    assert.deepStrictEqual(normalizeSearchParams(), defaults())
    assert.strictEqual(serializeSearchQuery(), '')
    assert.strictEqual(getSearchCacheKey(), '/search')
  })

  it('parses every supported field and ignores unrelated URL parameters', () => {
    assert.deepStrictEqual(
      parseSearchQuery(
        '?q=climate&category=politics&category=culture&author=a2&author=a1' +
          '&tag=t1&type=article&type=photo&from=2026-01-01&to=2026-12-31' +
          '&sort=newest&page=2&utm_source=test&limit=100'
      ),
      {
        q: 'climate',
        categories: ['culture', 'politics'],
        authors: ['a1', 'a2'],
        tags: ['t1'],
        types: ['article', 'photo'],
        datePreset: '',
        from: '2026-01-01',
        to: '2026-12-31',
        sort: 'newest',
        page: 2,
      }
    )
  })

  it('roundtrips Chinese, Cyrillic, emoji, quotes and URL metacharacters', () => {
    const input = {
      q: '台灣 "точная  фраза" 🌏 + & # ? / %',
      authors: ['a2', 'a1'],
      page: 3,
    }
    const search = serializeSearchQuery(input)
    assert(!search.includes('台灣'))
    assert(search.includes('%26'))
    assert.deepStrictEqual(
      parseSearchQuery(search),
      normalizeSearchParams(input)
    )
  })

  it('trims a query and replaces controls without collapsing phrase spaces', () => {
    assert.strictEqual(
      normalizeSearchParams({ q: '  "two  words"\nnext\u0000  ' }).q,
      '"two  words" next'
    )
  })

  it('trims outer whitespace before applying the query length limit', () => {
    const q = ' '.repeat(SEARCH_QUERY_MAX_LENGTH) + 'keyword'
    assert.strictEqual(normalizeSearchParams({ q }).q, 'keyword')
  })

  it('replaces lone surrogates before the old qs encoder can corrupt them', () => {
    const q = 'a\ud800b\udc00🌏'
    const params = normalizeSearchParams({ q })
    assert.strictEqual(params.q, 'a�b�🌏')
    assert.deepStrictEqual(
      parseSearchQuery(serializeSearchQuery(params)),
      params
    )
  })

  it('limits queries by Unicode code points without splitting emoji', () => {
    const q = '🌏'.repeat(SEARCH_QUERY_MAX_LENGTH + 1)
    const normalized = normalizeSearchParams({ q }).q
    assert.strictEqual(Array.from(normalized).length, SEARCH_QUERY_MAX_LENGTH)
    assert.strictEqual(normalized, '🌏'.repeat(SEARCH_QUERY_MAX_LENGTH))
    assert.strictEqual(
      parseSearchQuery(serializeSearchQuery({ q })).q,
      normalized
    )
  })

  it('deduplicates, sorts and validates stable IDs instead of accepting labels', () => {
    const input = [
      ' b ',
      'a',
      'a',
      '',
      'bad/id',
      'bad,id',
      '台灣',
      null,
      42,
      {},
    ]
    const params = normalizeSearchParams({
      categories: input,
      authors: input,
      tags: input,
    })
    assert.deepStrictEqual(params.categories, ['a', 'b'])
    assert.deepStrictEqual(params.authors, ['a', 'b'])
    assert.deepStrictEqual(params.tags, ['a', 'b'])
    assert.deepStrictEqual(input.slice(0, 3), [' b ', 'a', 'a'])
  })

  it('limits ID lengths and facet counts deterministically', () => {
    const authors = Array.from(
      { length: SEARCH_FILTER_MAX_VALUES + 5 },
      (_, i) => `id-${i}`
    )
    assert.deepStrictEqual(
      normalizeSearchParams({ authors }).authors,
      normalizeSearchParams({ authors: [...authors].reverse() }).authors
    )
    assert.strictEqual(
      normalizeSearchParams({ authors }).authors.length,
      SEARCH_FILTER_MAX_VALUES
    )
    assert.deepStrictEqual(
      normalizeSearchParams({
        tags: ['a'.repeat(SEARCH_FILTER_ID_MAX_LENGTH + 1)],
      }).tags,
      []
    )
    assert.strictEqual(
      normalizeSearchParams({ tags: ['a'.repeat(SEARCH_FILTER_ID_MAX_LENGTH)] })
        .tags.length,
      1
    )
  })

  it('supports both repeated facets and qs bracket arrays from Pagination', () => {
    const repeated = parseSearchQuery('?author=b&author=a&tag=t1&tag=t2')
    assert.deepStrictEqual(
      parseSearchQuery('?author[0]=b&author[1]=a&tag[0]=t1&tag[1]=t2'),
      repeated
    )
    assert.deepStrictEqual(parseSearchQuery('?author[]=b&author[]=a').authors, [
      'a',
      'b',
    ])
    assert.strictEqual(
      serializeSearchQuery(repeated),
      '?author=a&author=b&tag=t1&tag=t2'
    )
  })

  it('uses the first occurrence for repeated scalar parameters', () => {
    const result = parseSearchQuery(
      '?q=first&q=second&page=2&page=3&sort=oldest&sort=newest'
    )
    assert.strictEqual(result.q, 'first')
    assert.strictEqual(result.page, 2)
    assert.strictEqual(result.sort, 'oldest')
  })

  it('ignores nested objects and prototype-shaped URL parameters', () => {
    const result = parseSearchQuery(
      '?q[text]=ignored&author[name]=ignored&page[value]=2' +
        '&constructor[prototype][polluted]=yes&__proto__[polluted]=yes'
    )
    assert.deepStrictEqual(result, defaults())
    assert.strictEqual({}.polluted, undefined)
  })

  it('accepts a query string without its leading question mark', () => {
    assert.strictEqual(parseSearchQuery('q=example&page=2').page, 2)
  })

  it('handles malformed percent encoding without crashing', () => {
    assert.strictEqual(typeof parseSearchQuery('?q=%E0%A4%A').q, 'string')
  })

  it('rejects oversized query strings as a whole', () => {
    assert.deepStrictEqual(
      parseSearchQuery('?author=a&q=' + 'x'.repeat(SEARCH_URL_MAX_LENGTH)),
      defaults()
    )
  })

  it('rejects non-object states and non-string query strings', () => {
    ;[null, false, 42, [], 'q=value'].forEach(input => {
      assert.deepStrictEqual(normalizeSearchParams(input), defaults())
    })
    ;[null, false, 42, [], { q: 'value' }].forEach(input => {
      assert.deepStrictEqual(parseSearchQuery(input), defaults())
    })
  })

  it('accepts only defined content types, independently of article styles', () => {
    assert.deepStrictEqual(
      normalizeSearchParams({
        types: [...SEARCH_CONTENT_TYPES, 'article:v2:photo', 'interactive'],
      }).types,
      [...SEARCH_CONTENT_TYPES].sort()
    )
  })

  it('discards unknown content types before applying the selection limit', () => {
    const unknown = Array.from(
      { length: SEARCH_FILTER_MAX_VALUES },
      (_, i) => `aaa-${i}`
    )
    assert.deepStrictEqual(
      normalizeSearchParams({ types: [...unknown, 'photo'] }).types,
      ['photo']
    )
  })

  SEARCH_SORTS.forEach(sort => {
    it(`roundtrips the ${sort} sort`, () => {
      assert.strictEqual(
        parseSearchQuery(serializeSearchQuery({ sort })).sort,
        sort
      )
    })
  })

  it('falls back to relevance for unsupported sorts', () => {
    assert.strictEqual(
      parseSearchQuery('?sort=views;drop-table').sort,
      'relevance'
    )
  })

  it('accepts one-based integer page values', () => {
    assert.strictEqual(normalizeSearchParams({ page: 7 }).page, 7)
    assert.strictEqual(parseSearchQuery('?page=7').page, 7)
  })

  it('rejects invalid, fractional and unsafe page values', () => {
    ;[
      '0',
      '-1',
      '1.5',
      '2abc',
      '1e3',
      '01',
      'Infinity',
      '9007199254740992',
    ].forEach(page => {
      assert.strictEqual(parseSearchQuery(`?page=${page}`).page, 1, page)
    })
    ;[NaN, Infinity, -2, 0, 1.5, {}, true].forEach(page => {
      assert.strictEqual(normalizeSearchParams({ page }).page, 1)
    })
  })

  it('validates real calendar dates including Gregorian leap years', () => {
    ;['2024-02-29', '2000-02-29', '2026-12-31', '0001-01-01'].forEach(from => {
      assert.strictEqual(normalizeSearchParams({ from }).from, from)
    })
    ;[
      '2026-02-29',
      '1900-02-29',
      '2026-04-31',
      '2026-00-01',
      '2026-13-01',
      '2026-01-00',
      '0000-01-01',
      '2026-1-1',
      '2026-01-01T00:00:00Z',
    ].forEach(from => {
      assert.strictEqual(normalizeSearchParams({ from }).from, '', from)
    })
  })

  it('accepts inclusive same-day ranges and open-ended ranges', () => {
    const sameDay = normalizeSearchParams({
      from: '2026-01-01',
      to: '2026-01-01',
    })
    assert.strictEqual(sameDay.from, sameDay.to)
    assert.strictEqual(normalizeSearchParams({ from: '2026-01-01' }).to, '')
    assert.strictEqual(
      normalizeSearchParams({ to: '2026-01-01' }).to,
      '2026-01-01'
    )
  })

  it('clears reversed ranges instead of silently swapping dates', () => {
    const result = normalizeSearchParams({
      from: '2026-02-01',
      to: '2026-01-01',
    })
    assert.strictEqual(result.from, '')
    assert.strictEqual(result.to, '')
  })

  SEARCH_DATE_PRESETS.forEach(datePreset => {
    it(`preserves the relative ${datePreset} period without resolving a clock`, () => {
      const result = parseSearchQuery(
        `?period=${datePreset}&from=2026-01-01&to=2026-02-01`
      )
      assert.strictEqual(result.datePreset, datePreset)
      assert.strictEqual(result.from, '')
      assert.strictEqual(result.to, '')
      assert.strictEqual(serializeSearchQuery(result), `?period=${datePreset}`)
    })
  })

  it('ignores an unknown preset but retains valid absolute dates', () => {
    const result = parseSearchQuery('?period=decade&from=2026-01-01')
    assert.strictEqual(result.datePreset, '')
    assert.strictEqual(result.from, '2026-01-01')
  })

  it('produces canonical, idempotent URLs with defaults omitted', () => {
    const input =
      '?page=1&sort=relevance&author=b&author=a&author=b&q=hello&unknown=yes'
    const result = serializeSearchQuery(parseSearchQuery(input))
    assert.strictEqual(result, '?q=hello&author=a&author=b')
    assert.strictEqual(serializeSearchQuery(parseSearchQuery(result)), result)
  })

  it('distinguishes every applied criterion and page in the cache key', () => {
    const variants = [
      {},
      { q: 'word' },
      { categories: ['c'] },
      { authors: ['a'] },
      { tags: ['t'] },
      { types: ['photo'] },
      { datePreset: 'week' },
      { from: '2026-01-01' },
      { to: '2026-01-01' },
      { sort: 'newest' },
      { page: 2 },
    ]
    const keys = variants.map(getSearchCacheKey)
    assert.strictEqual(new Set(keys).size, variants.length)
    assert.strictEqual(
      getSearchCacheKey({ authors: ['b', 'a'] }),
      getSearchCacheKey({ authors: ['a', 'b', 'a'] })
    )
  })

  it('resets the page for every change of criteria without mutating state', () => {
    const current = { q: 'old', authors: ['a'], page: 4 }
    const changes = [
      { q: 'new' },
      { categories: ['c'] },
      { authors: [] },
      { tags: ['t'] },
      { types: ['photo'] },
      { datePreset: 'week' },
      { from: '2026-01-01' },
      { to: '2026-01-01' },
      { sort: 'oldest' },
    ]
    changes.forEach(change => {
      assert.strictEqual(
        updateSearchParams(current, { ...change, page: 8 }).page,
        1
      )
    })
    assert.deepStrictEqual(current, { q: 'old', authors: ['a'], page: 4 })
  })

  it('preserves pagination when criteria stay equivalent', () => {
    const current = { authors: ['a', 'b'], page: 4 }
    assert.strictEqual(
      updateSearchParams(current, { authors: ['b', 'a', 'a'] }).page,
      4
    )
    assert.strictEqual(updateSearchParams(current, { page: 5 }).page, 5)
    assert.strictEqual(updateSearchParams(current, null).page, 4)
  })

  it('switches explicitly from a relative preset to an absolute range', () => {
    const result = updateSearchParams(
      { datePreset: 'week', page: 3 },
      { datePreset: '', from: '2026-01-01', to: '2026-01-31' }
    )
    assert.strictEqual(result.datePreset, '')
    assert.strictEqual(result.from, '2026-01-01')
    assert.strictEqual(result.to, '2026-01-31')
    assert.strictEqual(result.page, 1)
  })
})
