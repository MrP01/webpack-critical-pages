/// <reference path="./penthouse.d.ts" />
import fs from "node:fs";
import path from "node:path";
import penthouse from "penthouse";
import puppeteer from "puppeteer";
import type { Contents } from "./webpack-bundle-tracker";

export type CriticalPage = { entrypoint: string; exampleUrl?: string | null };

function readEntries(folder: string): Record<string, { exampleUrl?: string | null }> {
  return JSON.parse(fs.readFileSync(path.join(folder, "entrypoints.json"), "utf8"));
}

/** The pages from the entrypoints.json of the root and of each app. */
export function getCriticalPages(base: string, apps: string[]): CriticalPage[] {
  return ["", ...apps].flatMap((app) =>
    Object.entries(readEntries(path.join(base, app))).map(([name, { exampleUrl }]) => ({
      entrypoint: app ? `${app}/${name}` : name,
      exampleUrl,
    })),
  );
}

/**
 * Writes <destination>/<entrypoint>.critical.css for all pages with an exampleUrl.
 * Without a language (""), the exampleUrl can also be a full one, for websites with several domains.
 * If some of them fail, the others are still written before it throws.
 */
export async function extractCriticalCSS(
  criticalPages: CriticalPage[],
  source: string,
  destination: string,
  webpackStats: Contents,
  language = "en",
  devServerUrl = "http://localhost:8000",
  penthouseOptions = {},
  concurrency = 4,
): Promise<void> {
  const queue = criticalPages.filter((page) => page.exampleUrl != null);
  const errors: Error[] = [];

  function getEntryPointCSS(entrypoint: string) {
    const files = webpackStats.chunks[entrypoint];
    if (!files) throw new Error(`${entrypoint} is not in the webpack stats`);
    return files
      .filter((file) => file.endsWith(".css"))
      .map((file) => fs.readFileSync(path.join(source, language, webpackStats.assets[file]!.path), "utf8"))
      .join("");
  }

  // Not the browser of penthouse: its Chrome 80 ignores @media (width >= 992px), so the rules for wide screens got lost
  const browser = await puppeteer.launch({
    headless: "shell",
    args: ["--no-sandbox", "--disable-dev-shm-usage"], // required in containers
  });

  // A new tab for each page. If penthouse sees the others, it gives the same one to several jobs. Without close(), as
  // it would also close our browser
  const newTabs = { pages: async () => [], newPage: () => browser.newPage(), version: () => browser.version() };

  async function work() {
    for (let page = queue.pop(); page; page = queue.pop()) {
      const url = new URL(`${language && `/${language}`}${page.exampleUrl}`, devServerUrl).href;
      const started = Date.now();
      try {
        const criticalCss: string = await penthouse({
          url,
          cssString: getEntryPointCSS(page.entrypoint),
          puppeteer: { getBrowser: () => newTabs },
          ...penthouseOptions,
        });
        const target = path.join(destination, `${page.entrypoint}.critical.css`);
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.writeFileSync(target, criticalCss);
        console.log(`\u2713 ${url} (${page.entrypoint}) in ${Date.now() - started}ms \u2192 ${criticalCss.length}b`);
      } catch (cause) {
        console.error(`\u2717 ${url} (${page.entrypoint}) failed after ${Date.now() - started}ms:`, cause);
        errors.push(new Error(`${url} (${page.entrypoint}) failed`, { cause }));
      }
    }
  }

  try {
    await Promise.all(Array.from({ length: concurrency }, work));
  } finally {
    await browser.close();
  }
  if (errors.length > 0) throw new AggregateError(errors, `No critical css for ${errors.length} page(s)`);
}
