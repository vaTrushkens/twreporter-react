/* eslint no-console: 0 */
/* global fetch */
const assert = require('assert')
const dns = require('dns').promises
const fs = require('fs')
const os = require('os')
const path = require('path')
const puppeteer = require('puppeteer')

const appOrigin = 'http://localhost:3000'
const apiOrigin = 'http://localhost:8080'
const resultRegion = '[aria-label="搜尋結果"]'
const queryInput = 'input[name="q"]'
const allowedOrigins = new Set([appOrigin, apiOrigin, 'http://localhost:5050'])

/** Attach to an explicitly supplied, already-running Chrome. Resolve the Docker
 * host alias to an IP because Chrome rejects non-local Host headers. This runner
 * never starts/stops services or downloads a browser, and closes only its own
 * incognito context. The debugging endpoint must not be exposed publicly.
 */
async function connectBrowser() {
  const endpoint = process.env.SEARCH_BROWSER_HTTP_URL
  if (!endpoint)
    throw new Error(
      'Set SEARCH_BROWSER_HTTP_URL to the Chrome debugging HTTP origin'
    )
  const url = new URL('/json/version', endpoint)
  const { address } = await dns.lookup(url.hostname, { family: 4 })
  url.hostname = address
  const response = await fetch(url)
  assert.strictEqual(
    response.status,
    200,
    'Chrome debugging endpoint is unavailable'
  )
  const version = await response.json()
  const socket = new URL(version.webSocketDebuggerUrl)
  socket.hostname = address
  return puppeteer.connect({ browserWSEndpoint: socket.href })
}

async function main() {
  const browser = await connectBrowser()
  let context
  let page
  let passed = 0
  const screenshots = fs.mkdtempSync(
    path.join(os.tmpdir(), 'search-browser-smoke-')
  )
  const check = async (name, run) => {
    await run()
    passed++
    console.log(`PASS ${name}`)
  }
  try {
    context = await browser.createIncognitoBrowserContext()
    page = await context.newPage()
    page.setDefaultTimeout(15000)
    const requests = []
    const exceptions = []
    let failSearch = false
    let fixtureSearch = null
    const session = await page.target().createCDPSession()
    await session.send('Runtime.enable')
    session.on('Runtime.exceptionThrown', ({ exceptionDetails }) => {
      exceptions.push({
        text: exceptionDetails.text,
        url: exceptionDetails.url || '',
      })
    })
    await page.setRequestInterception(true)
    page.on('request', request => {
      const url = new URL(request.url())
      requests.push(url.href)
      if (
        failSearch &&
        url.origin === apiOrigin &&
        url.pathname === '/v2/search'
      ) {
        return request.respond({
          status: 503,
          contentType: 'application/json',
          headers: { 'Access-Control-Allow-Origin': '*' },
          body: JSON.stringify({
            status: 'error',
            message: 'Smoke test unavailable',
          }),
        })
      }
      // Only the large-list scenario uses synthetic facets. Other API traffic
      // stays real; this fixture is not a claim about the mock archive size.
      if (
        fixtureSearch &&
        url.origin === apiOrigin &&
        url.pathname === '/v2/search'
      ) {
        return request.respond({
          status: 200,
          contentType: 'application/json',
          headers: { 'Access-Control-Allow-Origin': '*' },
          body: JSON.stringify(fixtureSearch),
        })
      }
      // Keep local SSR/API/assets real; do not contact analytics, CDNs or Google.
      if (
        allowedOrigins.has(url.origin) ||
        ['data:', 'blob:'].includes(url.protocol)
      )
        return request.continue()
      return request.abort()
    })
    const ready = () =>
      page.waitForFunction(
        selector => {
          const region = document.querySelector(selector)
          const input = document.querySelector('input[name="q"]')
          return (
            region &&
            region.getAttribute('aria-busy') === 'false' &&
            input &&
            Object.keys(input).some(key => key.startsWith('__reactProps'))
          )
        },
        {},
        resultRegion
      )
    const go = async search => {
      const response = await page.goto(`${appOrigin}/search${search}`, {
        waitUntil: 'networkidle0',
      })
      assert.strictEqual(response.status(), 200)
      await ready()
    }
    const countCards = () => page.$$eval('article', nodes => nodes.length)
    const noOverflow = () =>
      page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth
      )

    await check(
      'SSR HTML: direct URL, page two, empty result and filters',
      async () => {
        for (const [query, cards] of [
          ['?q=台灣', 10],
          ['?q=台灣&page=2', 10],
          ['?q=stage10-no-such-query-xyz', 0],
          ['?type=photo', 10],
          ['?tag=missing-tag', 0],
          ['?from=2026-01-01&to=2026-01-02', 0],
        ]) {
          const response = await fetch(`${appOrigin}/search${query}`)
          assert.strictEqual(response.status, 200)
          const html = await response.text()
          assert.strictEqual((html.match(/<article\b/g) || []).length, cards)
          assert(html.includes('window.__REDUX_STATE__='))
          assert(html.includes('aria-label="文章篩選"'))
          assert(!/cse\.google|gcse-search|google\.com\/cse/.test(html))
        }
      }
    )
    await page.setViewport({ width: 1280, height: 900 })
    await check(
      'desktop direct URL and refresh preserve applied filters',
      async () => {
        const requestStart = requests.length
        await go('?q=台灣&type=photo&sort=newest')
        await page.reload({ waitUntil: 'networkidle0' })
        await ready()
        assert(
          !requests.slice(requestStart).some(url => {
            const parsed = new URL(url)
            return (
              parsed.origin === apiOrigin && parsed.pathname === '/v2/search'
            )
          }),
          'SSR cache must avoid a duplicate client search request'
        )
        assert((await countCards()) > 0)
        assert.strictEqual(
          await page.$eval(queryInput, node => node.value),
          '台灣'
        )
        assert.strictEqual(
          await page.$eval(
            'input[name="types"][value="photo"]',
            node => node.checked
          ),
          true
        )
        assert.strictEqual(
          await page.$eval('aside details', node => node.open),
          true
        )
        assert(await noOverflow())
        await page.screenshot({ path: path.join(screenshots, 'desktop.png') })
      }
    )
    await check(
      'pagination, focus and browser back/forward use real results',
      async () => {
        await go('?q=台灣')
        const first = await page.$eval('article a', node =>
          node.getAttribute('href')
        )
        await page.click('[rel="next"]')
        await page.waitForFunction(
          selector =>
            new URLSearchParams(window.location.search).get('page') === '2' &&
            document.activeElement === document.querySelector(selector),
          {},
          resultRegion
        )
        await ready()
        assert.strictEqual(await countCards(), 10)
        assert.notStrictEqual(
          await page.$eval('article a', node => node.getAttribute('href')),
          first
        )
        await page.goBack()
        await ready()
        assert.strictEqual(
          await page.$eval('article a', node => node.getAttribute('href')),
          first
        )
        await page.goForward()
        await ready()
        assert.strictEqual(new URL(page.url()).searchParams.get('page'), '2')
      }
    )
    await check(
      'mobile long history and filters collapse without horizontal overflow',
      async () => {
        await page.setViewport({ width: 375, height: 900 })
        // Synthetic data lives only in this temporary incognito context.
        await page.evaluate(() =>
          window.localStorage.setItem(
            'twreporter.search-history.v1:guest',
            JSON.stringify({
              version: 1,
              queries: Array.from(
                { length: 10 },
                (_, index) => `${index} ${'long query '.repeat(17)}`
              ),
            })
          )
        )
        await go('?q=台灣')
        await page.waitForFunction(
          () =>
            document.querySelector('details[aria-label="近期搜尋"]')?.open ===
            false
        )
        assert.strictEqual(
          await page.$eval('aside details', node => node.open),
          false
        )
        assert(await noOverflow())
        assert(
          await page.$eval(
            'article',
            node => node.getBoundingClientRect().top < 900
          )
        )
        await page.screenshot({ path: path.join(screenshots, 'mobile.png') })
        await page.click('aside summary')
        assert.strictEqual(
          await page.$eval('aside details', node => node.open),
          true
        )
        assert(await noOverflow())
        await page.screenshot({
          path: path.join(screenshots, 'mobile-filters.png'),
        })
      }
    )
    await check(
      'filter changes reset page and active chips can remove them',
      async () => {
        await go('?q=台灣&page=2')
        await page.click('aside summary')
        await page.click('input[name="types"][value="photo"]')
        await page.waitForFunction(
          () =>
            new URLSearchParams(window.location.search).get('type') === 'photo'
        )
        await ready()
        assert.strictEqual(new URL(page.url()).searchParams.get('page'), null)
        await page.click('[aria-label="已套用篩選"] button')
        await page.waitForFunction(
          () => !new URLSearchParams(window.location.search).has('type')
        )
        await ready()
        assert.strictEqual(new URL(page.url()).searchParams.get('q'), '台灣')
      }
    )
    await check(
      'real tag lookup supports keyboard selection, URL updates and removal',
      async () => {
        const response = await fetch(
          `${apiOrigin}/v2/search?q=${encodeURIComponent('台灣')}`
        )
        const payload = await response.json()
        const chosen = payload.data.facets.tags.find(tag => tag.count > 0)
        assert(chosen, 'The mock search needs at least one matching tag')
        await go('?q=台灣&sort=oldest&page=2')
        await page.click('aside summary')
        const tagInput = '[aria-label="搜尋標籤選項"]'
        assert.strictEqual(
          await page.$eval(tagInput, node => node.getAttribute('role')),
          'combobox',
          'Reload fresh dev assets before testing tag autocomplete'
        )
        const requestStart = requests.length
        await page.focus(tagInput)
        // Exact ID lookup is deterministic even when dictionary names are duplicated.
        await page.type(tagInput, chosen.id)
        await page.waitForSelector('[aria-label="標籤建議"] [role="option"]')
        await page.keyboard.press('ArrowDown')
        assert(
          await page.$eval(tagInput, node =>
            Boolean(node.getAttribute('aria-activedescendant'))
          )
        )
        await page.screenshot({
          path: path.join(screenshots, 'mobile-tags.png'),
        })
        await page.keyboard.press('Enter')
        await page.waitForFunction(
          id =>
            new URLSearchParams(window.location.search)
              .getAll('tag')
              .includes(id),
          {},
          chosen.id
        )
        await ready()
        assert(
          requests
            .slice(requestStart)
            .some(url => new URL(url).pathname === '/v2/search/tags')
        )
        assert.strictEqual(
          new URL(page.url()).searchParams.get('sort'),
          'oldest'
        )
        assert.strictEqual(new URL(page.url()).searchParams.get('page'), null)
        assert((await countCards()) > 0)
        await page.click(
          '[aria-label="標籤篩選"] [aria-label="已選標籤"] button'
        )
        await page.waitForFunction(
          () => !new URLSearchParams(window.location.search).has('tag')
        )
        await ready()
      }
    )
    await check(
      'real title suggestions support keyboard selection and safe ARIA',
      async () => {
        const response = await fetch(
          `${apiOrigin}/v2/search?q=${encodeURIComponent('台灣')}`
        )
        const payload = await response.json()
        const title = payload.data.records[0].title
        // Choose a prefix from the real fixture title, rather than a fake suggestion.
        const prefix = Array.from(title)
          .slice(0, 4)
          .join('')
        await page.focus(queryInput)
        await page.keyboard.down('Control')
        await page.keyboard.press('A')
        await page.keyboard.up('Control')
        await page.keyboard.press('Backspace')
        await page.type(queryInput, prefix)
        await page.waitForSelector('[role="option"]')
        await page.keyboard.press('ArrowDown')
        const selected = await page.$eval(
          '[role="option"][aria-selected="true"]',
          node => node.textContent
        )
        assert(
          await page.$eval(queryInput, node =>
            Boolean(node.getAttribute('aria-activedescendant'))
          )
        )
        await page.screenshot({
          path: path.join(screenshots, 'mobile-suggestions.png'),
        })
        await page.keyboard.press('Enter')
        await page.waitForFunction(
          query =>
            new URLSearchParams(window.location.search).get('q') === query,
          {},
          selected
        )
        await ready()
        assert((await countCards()) > 0)
      }
    )
    await check(
      'empty results keep a successful, usable search page',
      async () => {
        await go('?q=stage10-no-such-query-xyz')
        assert.strictEqual(await countCards(), 0)
        assert(
          await page.$eval(resultRegion, node =>
            node.textContent.includes('找不到符合條件')
          )
        )
        assert.strictEqual(await page.$(`${resultRegion} [role="alert"]`), null)
      }
    )
    await check(
      'client API failure is visible and retry restores real results',
      async () => {
        await go('?q=台灣')
        failSearch = true
        await page.select('select[name="sort"]', 'oldest')
        await page.waitForSelector(`${resultRegion} [role="alert"]`)
        failSearch = false
        await page.click(`${resultRegion} [role="alert"] button`)
        await page.waitForFunction(
          selector =>
            !document.querySelector(`${selector} [role="alert"]`) &&
            document.querySelectorAll('article').length === 10,
          {},
          resultRegion
        )
        await ready()
      }
    )
    await check(
      'Redux history survives client remount without storage and stays out of SSR state',
      async () => {
        await page.setViewport({ width: 1280, height: 900 })
        await go('?q=台灣')
        const bundle = await page.$$eval('script[src]', nodes =>
          nodes.map(node => node.src).find(src => src.includes('search-page.'))
        )
        assert(bundle, 'Search bundle is missing')
        const source = await (await fetch(bundle)).text()
        assert(
          source.includes('hydrateSearchHistory'),
          'Reload fresh dev assets before testing Redux history'
        )
        assert.strictEqual(
          await page.evaluate(() =>
            Object.prototype.hasOwnProperty.call(
              window.__REDUX_STATE__,
              'searchHistory'
            )
          ),
          false
        )
        try {
          await page.evaluate(() => {
            window.localStorage.removeItem('twreporter.search-history.v1:guest')
            window.dispatchEvent(
              new window.StorageEvent('storage', {
                key: 'twreporter.search-history.v1:guest',
              })
            )
            Object.defineProperty(window, 'localStorage', {
              configurable: true,
              get() {
                throw new Error('Smoke storage denied')
              },
            })
          })
          await page.click(queryInput, { clickCount: 3 })
          await page.type(queryInput, '台灣')
          await page.keyboard.press('Enter')
          await page.waitForFunction(() =>
            document
              .querySelector('[aria-label="近期搜尋"]')
              ?.textContent.includes('本次瀏覽')
          )
          const homepage = await page.$('a[href="/"]')
          assert(homepage, 'A client home navigation link is required')
          await homepage.click()
          await page.waitForFunction(
            selector => !document.querySelector(selector),
            {},
            queryInput
          )
          await page.goBack()
          await ready()
          assert(
            await page.$eval('[aria-label="近期搜尋"]', node =>
              node.textContent.includes('台灣')
            )
          )
          await page.screenshot({
            path: path.join(screenshots, 'desktop-redux-history.png'),
          })
        } finally {
          // A fresh document restores the native storage getter, never the profile.
          await go('?q=台灣')
        }
      }
    )
    await check(
      'synthetic large facets: bounded DOM, native keyboard, tag ARIA and mobile wrapping',
      async () => {
        await page.setViewport({ width: 1280, height: 900 })
        await go('?q=台灣')
        assert(
          await page.$('aside [data-virtual-index]'),
          'Reload fresh dev assets before testing option windowing'
        )
        fixtureSearch = await (await fetch(
          `${apiOrigin}/v2/search?q=${encodeURIComponent('台灣')}`
        )).json()
        const values = Array.from({ length: 1000 }, (_, index) => ({
          id: `window-${index}`,
          name: `Window ${String(index).padStart(
            4,
            '0'
          )} ${'長標籤名稱測試 '.repeat(12)}`,
          count: 1,
        }))
        fixtureSearch.data.facets.authors = values
        fixtureSearch.data.facets.categories = values
        fixtureSearch.data.facets.tags = values
        try {
          await page.select('select[name="sort"]', 'oldest')
          const authors = '[aria-label="作者選項"]'
          await page.waitForSelector(`${authors}[data-windowed="true"]`)
          assert((await page.$$(`${authors} input`)).length < 35)
          await page.focus(`${authors} input`)
          await page.keyboard.press('End')
          await page.waitForFunction(
            () => document.activeElement.value === 'window-999'
          )
          assert(
            await page.$eval(authors, element => {
              const rect = element.getBoundingClientRect()
              const control = document.activeElement.getBoundingClientRect()
              return (
                control.top >= rect.top - 2 && control.bottom <= rect.bottom + 2
              )
            })
          )
          await page.keyboard.down('Shift')
          await page.keyboard.press('Tab')
          await page.keyboard.up('Shift')
          await page.waitForFunction(
            () => document.activeElement.value === 'window-998'
          )
          await page.keyboard.press('Home')
          await page.waitForFunction(
            () => document.activeElement.value === 'window-0'
          )
          await page.keyboard.press('Tab')
          await page.waitForFunction(
            () => document.activeElement.value === 'window-1'
          )
          await page.$eval(authors, element => {
            element.scrollTop = element.scrollHeight
          })
          await page.waitForSelector(`${authors} input[value="window-999"]`)
          assert.strictEqual(
            await page.evaluate(() => document.activeElement.value),
            'window-1'
          )
          assert((await page.$$(`${authors} input`)).length < 35)
          const tags = '[aria-label="搜尋標籤選項"]'
          await page.focus(tags)
          await page.keyboard.press('ArrowUp')
          await page.waitForFunction(
            selector => {
              const input = document.querySelector(selector)
              const active = document.getElementById(
                input.getAttribute('aria-activedescendant')
              )
              return active && active.getAttribute('aria-posinset') === '1000'
            },
            {},
            tags
          )
          assert(
            (await page.$$('[aria-label="標籤建議"] [role="option"]')).length <
              35
          )
          await page.keyboard.press('Enter')
          await page.waitForFunction(
            () =>
              new URLSearchParams(window.location.search).get('tag') ===
              'window-999'
          )
          await ready()
          await page.setViewport({ width: 375, height: 812 })
          await page.waitForFunction(
            () => !document.querySelector('aside details').open
          )
          await page.click('aside summary')
          await page.focus(tags)
          await page.keyboard.press('ArrowUp')
          await page.waitForFunction(
            selector => {
              const input = document.querySelector(selector)
              return Boolean(
                document.getElementById(
                  input.getAttribute('aria-activedescendant')
                )
              )
            },
            {},
            tags
          )
          assert(await noOverflow())
          await page.screenshot({
            path: path.join(screenshots, 'mobile-windowed-filters.png'),
          })
        } finally {
          fixtureSearch = null
        }
      }
    )
    await check(
      'SSR cards, disclosures and pagination links exist without JavaScript',
      async () => {
        await page.setJavaScriptEnabled(false)
        await page.goto(`${appOrigin}/search?q=台灣`, {
          waitUntil: 'networkidle0',
        })
        assert.strictEqual(await countCards(), 10)
        assert.strictEqual(
          await page.$eval('aside details', node => node.open),
          true
        )
        assert(await page.$('[rel="next"][href*="page=2"]'))
        await page.setJavaScriptEnabled(true)
      }
    )
    await check('Google CSE is absent from browser requests', async () => {
      assert(!requests.some(url => /cse\.google|google\.com\/cse/.test(url)))
    })
    await check('no new uncaught browser exceptions', async () => {
      const known = exceptions.filter(error =>
        error.url.includes('material-symbols-outlined.woff2')
      )
      if (known.length)
        console.log(
          `KNOWN dev font loaded as script: ${known.length} exceptions`
        )
      assert.deepStrictEqual(
        exceptions.filter(error => !known.includes(error)),
        []
      )
    })
    console.log(`${passed} passed, 0 failed; screenshots: ${screenshots}`)
  } catch (error) {
    if (page) {
      // Diagnostics must not mask the original failure, especially while the
      // storage-denied scenario is active or before navigation from about:blank.
      try {
        await page.screenshot({ path: path.join(screenshots, 'failure.png') })
        console.error(
          'Page diagnostics',
          await page.evaluate(() => {
            let storageBytes = null
            try {
              storageBytes = window.localStorage.getItem(
                'twreporter.search-history.v1:guest'
              )?.length
            } catch (storageError) {
              storageBytes = 'unavailable'
            }
            return {
              historyTag: document.querySelector('[aria-label="近期搜尋"]')
                ?.tagName,
              historyOpen: document.querySelector('[aria-label="近期搜尋"]')
                ?.open,
              storageBytes,
              filtersOpen: document.querySelector('aside details')?.open,
            }
          })
        )
      } catch (diagnosticError) {
        console.error('Page diagnostics unavailable:', diagnosticError.message)
      }
    }
    console.error(`${passed} passed, 1 failed; screenshots: ${screenshots}`)
    throw error
  } finally {
    if (context) await context.close()
    browser.disconnect()
  }
}

main().catch(error => {
  console.error(error)
  process.exitCode = 1
})
