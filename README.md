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
exclude their own group's filter. Authors/tags have local lookup within the
returned facet lists, not remote autocomplete. Selected values remain removable
with zero results. Active chips support individual removal and clearing all
filters while retaining the query and sort.

Relative date presets apply immediately; absolute dates are a draft until Apply.
Invalid/reversed ranges show an error without changing the URL. Dates are inclusive
Taipei calendar days, and either bound can be omitted. Filters and recent history
use native disclosures: they start open in SSR/without JavaScript and collapse
below 992px after client mount. Manual toggles survive query updates; crossing the
desktop breakpoint resets the disclosure. Deletion errors open history so the
warning remains visible. After explicit pagination, completed results (or their
error region) receive focus, unless the reader focused another control while
waiting. Draft/filter changes and back/forward do not move focus.

Fresh-code browser visual/mobile verification is still pending: on 2026-12-02,
the running Windows/Docker dev server served an older search chunk even after
file touches and `/webpack-dev-server/invalidate`. A coordinated environment
restart is needed before verifying these changes in Chrome. A pre-existing
font-resource script syntax error was also observed; it is not fixed here.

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
not break search: unavailable storage falls back to page-local memory, and a failed
persistent deletion is explicitly reported.

Guest history and histories keyed by the existing Redux account ID are separate;
pending/unknown authenticated identities cannot access guest history. The browser
entrypoint clears the previous account key on observed Redux logout/account changes,
even outside `/search`. This is local privacy hygiene, not encrypted storage, server
authorization or cross-device account history. No history endpoint was added and no
local history is serialized into SSR/Redux state.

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

Native search SSR and DOM interaction checks (run separately):

```powershell
docker compose -f compose.dev.yaml run --rm --no-deps dev yarn mocha --require @babel/register --reporter spec src/containers/Search.test.js
docker compose -f compose.dev.yaml run --rm --no-deps dev yarn mocha --require ./src/test/setup-search-dom.js --require @babel/register --reporter spec src/components/search/search-interactions.test.js
docker compose -f compose.dev.yaml run --rm --no-deps dev yarn mocha --require ./src/test/setup-search-dom.js --require @babel/register --reporter spec src/components/search/search-discovery.test.js
```

The SSR suite has 24 tests, including a real HTTP request through the store,
data-loader and application rendering middleware (API responses and asset metadata
are fixtures). The DOM suites have 32 search/filter/accessibility tests and 23 discovery/history
tests and use the existing jsdom dependency; they do not download or launch a
browser. Each DOM file must run in its own process with the bootstrap required
before ReactDOM/Helmet imports, separate from server-only tests. Discovery tests
replace only the HTTP transport, keeping the API adapter/validation real.
The complete server regression also includes 13 pure history/privacy tests. See
[AGENTS.md](AGENTS.md) for the full command.

# Build docker image

```
// install dependencies first
yarn install

// build the webpack bundles and transpile es6 to es5
make build

// build docker image
docker build -t twreporter-react:latest .
```

Cloud Run dev/staging 設定與維護方式見 [部署文件](deploy/README.md)。

# Testing

Run unit tests

```
make test
```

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
