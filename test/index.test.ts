import { afterAll, expect, spyOn, test } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { extractCriticalCSS, getCriticalPages } from "../src/index.ts";

const CSS = `.side{color:red}.below{color:blue}
@media (width>=992px){.main{margin-bottom:2000px}.row{display:flex}.wide{width:25%}}`;
// .wide is only above the fold if the browser understands the media query
const HTML = `<!doctype html><link rel="stylesheet" href="/x.css">
<div class="row"><div class="main">a</div><div class="wide side">b</div></div>
<div style="height:3000px"></div><p class="below">c</p>`;

const folder = fs.mkdtempSync(path.join(os.tmpdir(), "critical-"));
const server = Bun.serve({
  port: 0,
  fetch: ({ url }) =>
    url.endsWith(".css")
      ? new Response(CSS, { headers: { "content-type": "text/css" } })
      : new Response(HTML, { headers: { "content-type": "text/html" } }),
});
afterAll(() => {
  server.stop(true);
  fs.rmSync(folder, { recursive: true });
});

fs.mkdirSync(path.join(folder, "en"));
fs.mkdirSync(path.join(folder, "blog"));
fs.writeFileSync(path.join(folder, "en", "x.css"), CSS);
fs.writeFileSync(path.join(folder, "entrypoints.json"), '{"home": {"exampleUrl": "/"}, "internal": {"exampleUrl": null}}');
fs.writeFileSync(path.join(folder, "blog", "entrypoints.json"), '{"post": {"exampleUrl": "/post/"}}');
const stats = {
  status: "done",
  chunks: { home: ["x.css", "x.js"] },
  assets: { "x.css": { name: "x.css", path: "x.css" } },
};

test("collects the pages of the root and the apps", () => {
  expect(getCriticalPages(folder, ["blog"])).toEqual([
    { entrypoint: "home", exampleUrl: "/" },
    { entrypoint: "internal", exampleUrl: null },
    { entrypoint: "blog/post", exampleUrl: "/post/" },
  ]);
});

test("without a language, also with a full URL", async () => {
  const pages = [{ entrypoint: "home", exampleUrl: `http://127.0.0.1:${server.port}/` }];
  await extractCriticalCSS(pages, path.join(folder, "en"), path.join(folder, "plain"), stats, "", "http://localhost:1");
  expect(fs.readFileSync(path.join(folder, "plain", "home.critical.css"), "utf8")).toContain(".wide{");
}, 60_000);

test("many pages in parallel do not share their tabs", async () => {
  const names = Array.from({ length: 12 }, (_, i) => `page${i}`);
  const pages = names.map((entrypoint) => ({ entrypoint, exampleUrl: "/" }));
  const manyStats = { ...stats, chunks: Object.fromEntries(names.map((name) => [name, ["x.css"]])) };
  const url = `http://localhost:${server.port}`;
  await extractCriticalCSS(pages, folder, path.join(folder, "many"), manyStats, "en", url);
  expect(fs.readdirSync(path.join(folder, "many"))).toHaveLength(12);
}, 60_000);

test("keeps the rules for wide screens, and fails after writing the other pages", async () => {
  const pages = getCriticalPages(folder, ["blog"]); // blog/post is not in the stats
  const url = `http://localhost:${server.port}`;
  const log = spyOn(console, "error").mockImplementation(() => {}); // the failure is on purpose
  await expect(extractCriticalCSS(pages, folder, folder, stats, "en", url)).rejects.toThrow("1 page");
  expect(log).toHaveBeenCalledTimes(1);
  log.mockRestore();
  const critical = fs.readFileSync(path.join(folder, "home.critical.css"), "utf8");
  expect(critical).toContain(".wide{");
  expect(critical).toContain(".side{");
  expect(critical).not.toContain(".below");
}, 60_000);
