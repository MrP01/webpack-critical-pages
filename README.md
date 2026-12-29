# webpack-critical-pages

[![npm version](https://badge.fury.io/js/webpack-critical-pages.svg)](https://badge.fury.io/js/webpack-critical-pages)

Automatically generate critical css for a well-defined paging structure on multiple entrypoints.  
Initially designed for project structures using Python's Django Web Framework.

Blends in well with ![webpack5-bundle-tracker](https://pypi.org/project/django-webpack5-loader/).

It needs [Bun](https://bun.sh), as the package consists of TypeScript files, and the headless Chrome of puppeteer. Add
puppeteer to your own `devDependencies`, too. Then `bunx puppeteer browsers install chrome-headless-shell` gets the right
version, if `bun install` did not download it.

The root and each app have an `entrypoints.json` file with the following structure. Pages without an `exampleUrl` are
left out:

```json
{
  "vocdashboard": {
    "file": "./pages/vocdashboard/dashboard.js",
    "exampleUrl": "/vocabulary/"
  },
  "search": {
    "file": "./pages/search/search.js",
    "exampleUrl": "/vocabulary/search/?q=friends"
  }
}
```

With the website running, this script writes `<entrypoint>.critical.css` for each of them:

```js
import { extractCriticalCSS, getCriticalPages } from "webpack-critical-pages";

const pages = getCriticalPages("/path/to/project", ["app1", "app2", "feedback"]);
await extractCriticalCSS(
  pages,
  "build/bundles", // has a folder per language with the files of webpack
  "build/critical", // the destination
  await Bun.file("build/webpack-stats.json").json(), // from webpack-bundle-tracker
  "en", // for the folder and the URLs, which are <server>/<language><exampleUrl>. Or "", then an exampleUrl can be a full one
  "http://localhost:8000",
  { width: 1300, height: 900 }, // options of penthouse
);
```

If a page fails, the others are still written, and then it throws.

To avoid the old Chrome that penthouse downloads for itself, add `"overrides": { "puppeteer": "^26.3.0" }` to your
`package.json`.

[django-webpack-pages](https://pypi.org/project/django-webpack-pages/) puts the critical css into the pages.

## Changes in 0.3

- It uses a current Chrome. The one of penthouse ignored `@media (width >= 992px)`, so rules for wide screens got lost.
- `extractCriticalCSS` throws if a page fails.
- `loadEntrypoints` and `fetchPageEntries` are gone.

## Development

```bash
bun test
bun x tsc -p .
bun publish
```
