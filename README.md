[![CircleCI](https://circleci.com/gh/twreporter/twreporter-react/tree/master.svg?style=shield)](https://circleci.com/gh/twreporter/twreporter-react/tree/master)
[![Tag](https://img.shields.io/github/tag/twreporter/twreporter-react.svg)](https://github.com/twreporter/twreporter-react/tags)
[![Join the chat at https://gitter.im/twreporter/twreporter-react](https://badges.gitter.im/Join%20Chat.svg)](https://gitter.im/twreporter/twreporter-react?utm_source=badge&utm_medium=badge&utm_campaign=pr-badge&utm_content=badge)

# TW Reporter

New Media foundation in Taiwan.

# Contains

- [x] [PWA](https://developers.google.com/web/progressive-web-apps/)
- [x] [Webpack](https://webpack.github.io)
- [x] [Babel](https://babeljs.io/)
- [x] [React](https://facebook.github.io/react/)
- [x] [Redux](https://github.com/reactjs/redux)
- [x] Isomorphic/Universal rendering
- [x] [Express](https://github.com/expressjs/express.git)
- [x] Hot Module Replacement
- [x] Code splitting

# Environment

Install [Node.js](https://nodejs.org/en/) v24.22.1. With nvm, run `nvm use`.

# Installation

`yarn install`

# Production start

`make start`

# Development start

`make dev`

# Local search mock API (Docker)

For the Windows/Docker development setup, run from the repository root:

```powershell
docker compose -f compose.dev.yaml up
```

The mock API is available at `http://localhost:8080`. If it was already running
before the search endpoints were added, stop the foreground Compose session with
Ctrl+C and start it again. The mock API process does not reload source changes;
do not start a second copy on the same ports. Dependencies stay in the Docker volume.

These read-only endpoints are mounted **only in the testing server**, not in the
production application:

| GET endpoint                   | Response data                                               |
| ------------------------------ | ----------------------------------------------------------- |
| `/v2/search?q=...&page=1`      | Up to 10 cards, exact totals and facets                     |
| `/v2/search/filters`           | Category and content-type dictionaries                      |
| `/v2/search/authors?q=...`     | Up to 20 authors matching a name or exact ID                |
| `/v2/search/tags?q=...`        | Up to 20 tags matching a name or exact ID                   |
| `/v2/search/suggestions?q=...` | Up to 8 unique title suggestions, from 3 Unicode characters |
| `/v2/search/popular`           | Fixed example queries, **not measured popularity**          |

Success responses use `{ status: 'success', data: ... }`. Search data contains
`records`, `meta` and `facets`; records use camelCase field names. Lookup totals
count all matching values, before the limit. Author/tag lookups are global
published-content dictionaries, independent of article filters. Mock responses
are marked `meta.demo: true` and use `Cache-Control: no-store`.

For example, after starting/restarting the environment, open
<http://localhost:8080/v2/search?type=photo> to inspect the JSON response.
The `/search` page renders native React result cards in SSR HTML and reuses the
prefetched Redux cache on client mount. Google CSE is no longer loaded. The page
supports draft input with IME composition, safe text highlighting, sorting,
10-result pagination, retryable errors and URL-backed back/forward navigation.
Filter controls cover categories, writers, tags, content types and publication
dates. Selections update the URL immediately and reset the page; values within a
group use OR, groups use AND. Counts come from API facets before pagination and
exclude their own group's filter. Authors have local lookup within the returned
facets. Tags use a multi-value combobox with removable chips and remote dictionary
suggestions through `/v2/search/tags`: from one character, after a 300 ms debounce,
with IME and ArrowUp/Down/Enter/Escape support. Empty focused input uses the current
facet tags without HTTP. Lookup failures do not break results; stale requests are
cancelled/ignored. Dictionary counts are never displayed as current result counts.
Selected values remain removable with zero results; each group allows at most 20.
Active chips support individual removal and clearing all filters while retaining
the query and sort.

Lists with more than 40 category/author facet values or tag suggestions use
client-side windowing with overscan. Measured row heights support wrapped names;
resize updates measurements and preserves the scroll anchor. Focused/active rows
stay mounted, native checkboxes remain reachable with Tab/Shift+Tab and arrow or
Home/End keys, and combobox active IDs refer to mounted options. SSR/no-JavaScript
keeps complete lists. Article cards are **not virtualized**: pagination stays at
10 articles per page. No virtualization dependency was added.

Relative date presets apply immediately; absolute dates are a draft until Apply.
Invalid/reversed ranges show an error without changing the URL. Dates are inclusive
Taipei calendar days, and either bound can be omitted. Filters and recent history
use native disclosures: they start open in SSR/without JavaScript and collapse
below 992px after client mount. Manual toggles survive query updates; crossing the
desktop breakpoint resets the disclosure. Deletion errors open history so the
warning remains visible. After explicit pagination, completed results (or their
error region) receive focus, unless the reader focused another control while
waiting. Draft/filter changes and back/forward do not move focus.

On 2026-12-02, Chrome 158 smoke checks passed against fresh local dev assets at
1280px and 375px: direct URLs/refresh, back/forward, pagination focus, filters,
long history, real mock suggestions, empty results, client API errors/retry and
SSR without JavaScript. Screenshots were inspected; no horizontal overflow was
observed. External resources are deliberately blocked in this check, so it does
not validate CDN images, external fonts or analytics. A known dev font resource
is incorrectly loaded as a script and raises a syntax error; this is reported
separately, not fixed or counted as a clean browser console.

Windows/Docker file watching previously served an older search chunk even after
`/webpack-dev-server/invalidate`. A coordinated environment restart resolved the
stale-asset blocker. If it recurs, confirm the served chunk contains the new code
before drawing conclusions from browser tests.

Focus the search field to load title suggestions from 3 Unicode characters with a
300 ms debounce, or popular queries for an empty draft. Arrow keys/Enter select,
Escape/blur close the list, and IME composition does not submit intermediate text.
Typing does not change the applied URL. Requests are cancelled on text/origin
changes, blur or unmount; stale replies cannot replace current options. Mock popular
queries are labeled demonstration examples, not measured popularity.

Recent searches store at most 10 normalized, case-insensitively deduplicated query
strings in this browser. Only explicit submit/selection records a query; SSR, direct
URL visits, filters and back/forward do not. History supports selection, individual
removal and clearing, and listens for changes from other tabs. Storage failures do
not break search: unavailable storage falls back to memory in the current browser
Redux store, surviving client-side unmount/remount but not a full reload. A failed
persistent deletion is explicitly reported. Returning to search refreshes available
storage to include changes made by another tab while the page was unmounted.

Guest history and histories keyed by the existing Redux account ID are separate;
pending/unknown authenticated identities cannot access guest history. The root
reducer clears mismatched in-memory history before subscribers run. The browser
entrypoint clears the previous account key on observed Redux logout/account changes,
even outside `/search`, retaining the last confirmed identity through pending auth.
This is local privacy hygiene, not encrypted storage, server authorization or
cross-device account history. No history endpoint was added.

`searchHistory` is a private browser-only Redux branch, hydrated from localStorage
by the history hook. Preloaded history is ignored. It is omitted from the public
SSR hydration snapshot without mutating the store, and its state/action payloads
are redacted in Redux DevTools. This does not redact unrelated Redux data, such as
the applied public query in the search cache/URL, or change existing auth handling.

`/search` requires `/v2/search` at the configured API origin: upstream errors
redirect to `/error/500`, not to a mock fallback. The local testing server supplies
that endpoint; a production backend still needs to implement it before deployment.
If an already-running SSR process retains an older store factory, restart the
foreground Compose session manually (Ctrl+C, then the command above); do not
start another instance on the same ports.

`src/api/search.js` provides the browser/SSR client. Pass the current Redux
`origins.api` as `apiOrigin`; there is no automatic production-to-mock fallback.
The client validates response shapes, uses an 8-second timeout, and accepts Axios
`cancelToken` in method options. Account history and authentication are not yet
implemented by this API.

To run the API tests without starting the development servers:

```powershell
docker compose -f compose.dev.yaml run --rm --no-deps dev yarn mocha --require @babel/register --reporter spec src/mock-api/search.test.js src/api/search.test.js
```

Tests use temporary loopback ports inside the test container, close them afterwards,
and mock external HTTP requests. They do not use or restart the service on port 8080.

## Run all verified search tests from PowerShell

From the repository root, with Docker Desktop running and dependencies already
installed:

```powershell
powershell -NoProfile -File .\scripts\test-search.ps1
```

The wrapper runs 266 server, 32 UI, 30 discovery, 26 advanced-filter and 15
option-window tests (**369 total**) in five separate Docker/Mocha processes.
No host Node/Yarn, dev servers or browser are required.
It streams the test output, then prints a table of passed/failed counts, status
and elapsed seconds for each suite. All suites run even when an earlier one
fails. Logs and `results.json` are saved as UTF-8 in a new Windows temporary
`search-tests-*` directory; its full path is printed. Exit codes: `0` success,
`1` a failed suite/missing test summary, `2` a runner/setup error. Blank counts
mean the test process did not provide a complete summary, not zero failures.

For compact output:

```powershell
powershell -NoProfile -File .\scripts\test-search.ps1 -Reporter dot
```

To also run Chrome smoke checks, first prepare the browser and running services
as described below, then supply the actual debugging port:

```powershell
powershell -NoProfile -File .\scripts\test-search.ps1 -Browser -BrowserHttpUrl http://host.docker.internal:57084
```

Alternatively, supply the endpoint in `SEARCH_BROWSER_HTTP_URL` and use `-Browser`.
The wrapper never installs dependencies, starts/stops services or runs a build.
It does not run the legacy screenshot suite. Windows PowerShell 5.1 was verified;
PowerShell 7 has not been checked.

Native search SSR and DOM interaction checks (run separately):

```powershell
docker compose -f compose.dev.yaml run --rm --no-deps dev yarn mocha --require @babel/register --reporter spec src/containers/Search.test.js
docker compose -f compose.dev.yaml run --rm --no-deps dev yarn mocha --require ./src/test/setup-search-dom.js --require @babel/register --reporter spec src/components/search/search-interactions.test.js
docker compose -f compose.dev.yaml run --rm --no-deps dev yarn mocha --require ./src/test/setup-search-dom.js --require @babel/register --reporter spec src/components/search/search-discovery.test.js
docker compose -f compose.dev.yaml run --rm --no-deps dev yarn mocha --require ./src/test/setup-search-dom.js --require @babel/register --reporter spec src/components/search/search-filters-advanced.test.js
docker compose -f compose.dev.yaml run --rm --no-deps dev yarn mocha --require ./src/test/setup-search-dom.js --require @babel/register --reporter spec src/components/search/search-options-window.test.js
docker compose -f compose.dev.yaml run --rm --no-deps dev yarn mocha --require @babel/register --reporter spec src/utils/search-option-window.test.js
docker compose -f compose.dev.yaml run --rm --no-deps dev yarn mocha --require @babel/register --reporter spec src/redux/search-history.test.js src/redux/create-store.test.js src/utils/search-history.test.js
```

The SSR suite has 25 tests, including a real HTTP request through the store,
data-loader and application rendering middleware (API responses and asset metadata
are fixtures), plus exclusion of private history from the real HTML shell. The DOM
suites have 32 search/filter/accessibility, 30 discovery/Redux-history and 26 tag
autocomplete tests, plus 15 option-window DOM tests with measured-height
fixtures. Twelve additional server tests cover window calculations and complete SSR
lists. DOM tests use the existing jsdom dependency; they do not download or launch a
browser. Each DOM file must run in its own process with the bootstrap required
before ReactDOM/Helmet imports, separate from server-only tests. Discovery tests
replace only the HTTP transport, keeping the API adapter/validation real.
The complete server regression also includes 13 history utility/privacy tests and
26 private Redux-history tests (scopes, storage failures, logout, SSR snapshots and
DevTools sanitizers). See [AGENTS.md](AGENTS.md) for the full commands.

## Real-browser search smoke

`src/test/search-browser-smoke.js` runs against the existing local app (3000),
Webpack (5050) and mock API (8080). It requires Node 24 inside the dev container
and an already-running Chrome debugging HTTP endpoint reachable from that
container. Use a separate temporary Chrome profile and keep the debugging
endpoint private; do not expose it publicly. The runner does not install or
launch Chrome, create forwarding rules, or start/stop the application.

The verified invocation used the endpoint below; replace its port with the one
assigned to your debugging browser:

```powershell
docker compose -f compose.dev.yaml exec -T -e SEARCH_BROWSER_HTTP_URL=http://host.docker.internal:57084 dev node src/test/search-browser-smoke.js
```

The runner creates and closes its own incognito context, never accesses normal
browser history, and blocks external network requests. SSR and local API requests
are real, except for one deliberately injected client-side HTTP 503 used to check
retry; long history is synthetic. On 2026-12-02, **12 scenarios passed, 0 failed**
including real tag lookup, keyboard selection and chip removal. The runner now
contains a thirteenth scenario with synthetic 1000-value category/author/tag facets,
wrapped labels, bounded DOM, keyboard focus and mobile resizing. This new scenario
is not browser verified: it failed waiting for windowing because Webpack served a
chunk with tag autocomplete but without `VirtualizedOptions`/`data-windowed`.
The latest diagnostic explicitly requests fresh dev assets. No service restart or
production build was performed in stage 12. Refresh dev manually before retrying.
The synthetic facet response is limited to that scenario, not a real-archive claim.
Stage 13 adds a fourteenth scenario: Redux history survives client-side navigation
and remount with storage denied, and stays out of the SSR hydration snapshot.
Its browser verification is also blocked: the latest run passed 9 earlier scenarios
then failed the freshness guard because the served search bundle lacks
`hydrateSearchHistory`. Stage 13's 369 server/DOM tests passed, but they do not
establish fresh-browser behavior. Services were not restarted and no build ran.
Failure diagnostics tolerate denied storage without masking the original error.
Screenshots are
written to a new container `/tmp/search-browser-smoke-*` directory printed by the
runner; they are not committed. This is not a pixel-baseline test, an exhaustive
accessibility audit, a production API check, or validation of every app page.

# Build docker image

```
// install dependencies first
yarn install

// build the webpack bundles and transpile es6 to es5
make build

// build docker image
docker build -t twreporter-react:latest .
```

Before building, stop the project's dev service with permission: it shares
generated files with the build. The verified Docker sequence is:

```powershell
docker compose -f compose.dev.yaml stop dev
docker compose -f compose.dev.yaml run --rm --no-deps dev make build
docker compose -f compose.dev.yaml up -d dev
```

On 2026-12-02, `make build` completed successfully (Webpack, service worker and
251 Babel-transpiled files). Webpack warned about asset/entrypoint sizes, including
an 8.43 MiB main entrypoint; Browserslist also reported an outdated database.
Dependencies were not changed. Restarting dev regenerates development assets;
this check does not deploy or test the production API/server.

Cloud Run dev/staging 設定與維護方式見 [部署文件](deploy/README.md)。

# Testing

The standard `yarn test` is a placeholder and the Makefile has no `test` target.
Use the explicit search SSR/DOM commands above and the full regression command
in [AGENTS.md](AGENTS.md); do not treat `yarn test` as a passing test suite.

Run ui-test (It will take some time to compare screenshots)

```
// start dev servers for ui-test
make dev
// run ui-test
make ui-test
```

# License

- Copyright (C) 2015 - 2018 The Reporter 報導者. All rights reserved.
- Distributed under the GNU AGPL v3.0
