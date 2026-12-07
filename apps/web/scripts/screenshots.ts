// Opens the running web page in one headless Chromium, takes full-page screenshots of each
// state into docs/screenshots, and prints what it measured: sideways overflow, broken images,
// console messages, tab order and tooltip bounds. Run with the dev servers up:
//   npm run screenshots -w apps/web -- [name ...]
import { mkdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { chromium, type Page } from 'playwright';

const BASE = process.env.BASE_URL ?? 'http://localhost:5180';
// When set, each section of a page is also saved here on its own, for a closer look.
const SECTION_DIR = process.env.SECTION_DIR;
const OUT = fileURLToPath(new URL('../../../docs/screenshots/', import.meta.url));

interface Shot {
  name: string;
  path: string;
  width: number;
  // Waits for this text before measuring.
  ready: string;
  // Image requests matching this glob are refused, to show the fallback.
  block?: string;
  probe?: 'tabs' | 'tooltips' | 'items' | 'radar';
  // CSS selectors clicked, in order, after the page is ready and before the screenshot.
  click?: string[];
  // Waits for this text after the clicks.
  after?: string;
  // Answers every /api/matches request in the page with this, or never when 'hang'. The
  // servers are not touched: this shows states that need a failure or a slow parse.
  stub?: Answer | 'hang' | { GET: Answer; POST: Answer };
}

interface Answer {
  status: number;
  body: unknown;
}

function isAnswer(value: unknown): value is Answer {
  return typeof value === 'object' && value !== null && 'status' in value && 'body' in value;
}

const FIXTURES = new URL('../src/features/match/fixtures/', import.meta.url);

async function fixture(matchId: number): Promise<Record<string, unknown>> {
  return JSON.parse(await readFile(new URL(`state-${matchId}.json`, FIXTURES), 'utf8')) as Record<
    string,
    unknown
  >;
}

function job(status: string, fields: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    matchId: 123,
    status,
    attempts: 0,
    lastError: null,
    matchNotFound: false,
    parseNotRequested: false,
    retry: null,
    nextCheckAt: null,
    createdAt: '2026-12-07T03:00:00.000Z',
    updatedAt: '2026-12-07T03:00:00.000Z',
    ...fields,
  };
}

const MATCH = 8855104859;

const SHOTS: Shot[] = [
  { name: 'landing-1440', path: '/', width: 1440, ready: 'Read a Dota 2 match' },
  { name: 'landing-390', path: '/', width: 390, ready: 'Read a Dota 2 match' },
  ...[1440, 1280, 768, 390].map((width) => ({
    name: `report-${MATCH}-${width}`,
    path: `/?match=${MATCH}`,
    width,
    ready: 'Key moments',
    probe:
      width === 1440 || width === 390
        ? ('tooltips' as const)
        : width === 768
          ? ('items' as const)
          : ('radar' as const),
  })),
  {
    name: `report-${MATCH}-player-128-1440`,
    path: `/?match=${MATCH}&player=128`,
    width: 1440,
    ready: 'Key moments',
    probe: 'tabs',
  },
  {
    name: `report-${MATCH}-image-blocked-1440`,
    path: `/?match=${MATCH}`,
    width: 1440,
    ready: 'Key moments',
    block: '**/heroes/lion.png*',
  },
  ...[1440, 1280, 768, 390].map((width) => ({
    name: `report-9124853730-${width}`,
    path: '/?match=9124853730',
    width,
    ready: 'Key moments',
    probe: 'radar' as const,
  })),
  {
    name: 'basic-9125267501-1440',
    path: '/?match=9125267501',
    width: 1440,
    ready: 'Only the basic data',
  },
  {
    name: 'unparsed-9125266122-1440',
    path: '/?match=9125266122',
    width: 1440,
    ready: 'Only the basic data',
  },
  {
    name: 'invalid-id-1440',
    path: '/?match=12x',
    width: 1440,
    ready: 'A match id is a whole number',
  },
  {
    name: 'not-found-1440',
    path: '/?match=123',
    width: 1440,
    ready: 'OpenDota has no match',
    stub: {
      status: 200,
      body: {
        job: job('failed', {
          matchNotFound: true,
          lastError: 'OpenDota has no match with this id (HTTP 404)',
        }),
        match: null,
        metrics: null,
      },
    },
  },
  {
    name: 'unreachable-390',
    path: '/?match=123',
    width: 390,
    ready: 'The API is not answering',
    stub: { status: 502, body: '' },
  },
  { name: 'opening-1440', path: '/?match=123', width: 1440, ready: 'Opening match', stub: 'hang' },
  {
    name: 'report-8855104859-patches-open-1440',
    path: `/?match=${MATCH}`,
    width: 1440,
    ready: 'Items in this match',
    click: [
      '.changes-row summary:has-text("Wraith King")',
      '.changes-row summary:has-text("Bloodthorn")',
    ],
  },
  { name: 'patches-1440', path: '/patches', width: 1440, ready: '7.42a' },
  { name: 'patches-390', path: '/patches', width: 390, ready: '7.42a' },
  { name: 'patch-7.41d-1440', path: '/patches/7.41d', width: 1440, ready: 'Neutral items' },
  { name: 'patch-7.41d-390', path: '/patches/7.41d', width: 390, ready: 'Neutral items' },
  { name: 'patch-7.23-1440', path: '/patches/7.23', width: 1440, ready: 'separate page' },
  {
    name: 'not-looked-up-1440',
    path: '/?match=123',
    width: 1440,
    ready: 'is not here yet',
    stub: { status: 404, body: { error: 'match 123 has not been submitted' } },
  },
  {
    name: 'limited-1440',
    path: '/?match=123',
    width: 1440,
    ready: 'is not here yet',
    click: ['main button:has-text("Look up")'],
    after: 'Too many new lookups',
    stub: {
      GET: { status: 404, body: { error: 'match 123 has not been submitted' } },
      POST: {
        status: 429,
        body: {
          error:
            'this address has started 10 new match lookups in the last 60 minutes, the most allowed. Matches already looked up can still be read.',
          retryAfterSeconds: 720,
        },
      },
    },
  },
  {
    name: 'failed-retryable-1440',
    path: '/?match=123',
    width: 1440,
    ready: 'could not be processed',
    stub: {
      status: 200,
      body: {
        job: job('failed', {
          lastError: 'OpenDota answered HTTP 500',
          retry: { allowed: true, retryAt: null, reason: null },
        }),
        match: null,
        metrics: null,
      },
    },
  },
];

interface Measured {
  name: string;
  sidewaysPx: number;
  pageHeight: number;
  brokenImages: string[];
  fallbacks: number;
  images: number;
  console: string[];
  overflowing: string[];
  probe?: unknown;
}

async function loadAll(page: Page): Promise<void> {
  await page.evaluate(async () => {
    for (let y = 0; y < document.body.scrollHeight; y += 500) {
      window.scrollTo(0, y);
      await new Promise((resolve) => setTimeout(resolve, 80));
    }
    window.scrollTo(0, 0);
  });
  await page
    .waitForFunction(() => [...document.images].every((img) => img.complete), null, {
      timeout: 15000,
    })
    .catch(() => undefined);
}

async function measure(page: Page): Promise<Omit<Measured, 'name' | 'console' | 'probe'>> {
  return page.evaluate(() => {
    const width = document.documentElement.clientWidth;
    const scrollers = [...document.querySelectorAll('.table-scroll')];
    const overflowing = [...document.querySelectorAll('body *')]
      .filter((el) => {
        const box = el.getBoundingClientRect();
        if (box.width === 0 || box.right <= width + 1) return false;
        // Content that scrolls inside its own container does not move the page.
        return (
          !scrollers.some((s) => s !== el && s.contains(el)) &&
          el.closest('.visually-hidden') === null
        );
      })
      .slice(0, 8)
      .map((el) => `${el.tagName.toLowerCase()}.${el.className.toString().split(' ')[0] ?? ''}`);
    return {
      sidewaysPx: document.documentElement.scrollWidth - width,
      pageHeight: document.documentElement.scrollHeight,
      brokenImages: [...document.images]
        .filter((img) => img.complete && img.naturalWidth === 0)
        .map((img) => img.src.split('/').pop() ?? img.src),
      fallbacks: document.querySelectorAll('.img-fallback').length,
      images: document.images.length,
      overflowing,
    };
  });
}

// The first 40 stops of the Tab key, as tag, class and label.
async function tabOrder(page: Page): Promise<string[]> {
  const stops: string[] = [];
  await page.locator('body').focus();
  for (let i = 0; i < 40; i += 1) {
    await page.keyboard.press('Tab');
    stops.push(
      await page.evaluate(() => {
        const el = document.activeElement;
        if (el === null) return 'none';
        const label = el.getAttribute('aria-label') ?? el.textContent ?? '';
        return `${el.tagName.toLowerCase()}.${el.getAttribute('class') ?? ''} ${label.trim().slice(0, 40)}`;
      }),
    );
  }
  return stops;
}

// Focuses every chart marker and checks its tooltip stays inside the viewport.
// The radar's axis labels: inside the chart and apart from each other, and the position rows'
// hero names not cut off.
async function radarLabels(page: Page): Promise<{
  labels: number;
  outside: string[];
  overlapping: string[];
  clippedHeroNames: number;
}> {
  return page.evaluate(() => {
    const svg = document.querySelector('.radar-chart');
    const labels = [...document.querySelectorAll('.radar-label')];
    const box = svg?.getBoundingClientRect();
    const rects = labels.map((label) => ({
      text: label.textContent ?? '',
      rect: label.getBoundingClientRect(),
    }));
    const outside = rects
      .filter(
        ({ rect }) =>
          box === undefined ||
          rect.left < box.left - 0.5 ||
          rect.right > box.right + 0.5 ||
          rect.top < box.top - 0.5 ||
          rect.bottom > box.bottom + 0.5,
      )
      .map(({ text }) => text);
    const overlapping: string[] = [];
    rects.forEach((a, i) => {
      rects.slice(i + 1).forEach((b) => {
        const apart =
          a.rect.right <= b.rect.left ||
          b.rect.right <= a.rect.left ||
          a.rect.bottom <= b.rect.top ||
          b.rect.bottom <= a.rect.top;
        if (!apart) overlapping.push(`${a.text} and ${b.text}`);
      });
    });
    const names = [...document.querySelectorAll('.position .lane-hero > span:last-child')];
    const clippedHeroNames = names.filter((name) => name.scrollWidth > name.clientWidth + 1).length;
    return { labels: labels.length, outside, overlapping, clippedHeroNames };
  });
}

async function tooltipBounds(page: Page): Promise<{ checked: number; outside: string[] }> {
  const markers = page.locator('.game-chart .marker');
  const count = await markers.count();
  const outside: string[] = [];
  for (let i = 0; i < count; i += 1) {
    await markers.nth(i).focus();
    const box = await page.locator('.game-chart .tooltip').boundingBox();
    const viewport = page.viewportSize();
    if (box === null || viewport === null) {
      outside.push(`marker ${i}: no tooltip`);
      continue;
    }
    if (box.x < 0 || box.x + box.width > viewport.width || box.y < 0) {
      outside.push(`marker ${i}: x ${Math.round(box.x)} to ${Math.round(box.x + box.width)}`);
    }
    if (SECTION_DIR !== undefined && (i === 0 || i === count - 1)) {
      await page
        .locator('.game-chart')
        .screenshot({ path: `${SECTION_DIR}/focus-${viewport.width}-${i}.png` });
    }
  }
  return { checked: count, outside };
}

async function waitingShot(): Promise<Shot> {
  const unparsed = await fixture(9125266122);
  const match = unparsed.match as Record<string, unknown>;
  return {
    name: 'waiting-1440',
    path: '/?match=9125266122',
    width: 1440,
    ready: 'Waiting for OpenDota',
    stub: {
      status: 200,
      body: {
        job: job('parse_requested', { matchId: 9125266122, attempts: 2 }),
        match: { ...match, isParsed: false },
        metrics: null,
      },
    },
  };
}

// Focuses the first and last item that can take focus, and checks the tooltip stays inside the
// viewport.
async function itemTooltips(page: Page): Promise<{ checked: number; outside: string[] }> {
  const items = page.locator('.scoreboard .item-hit[tabindex="0"]');
  const count = await items.count();
  const outside: string[] = [];
  for (const i of [0, count - 1]) {
    await items.nth(i).focus();
    const box = await page.locator('.tooltip-fixed').boundingBox();
    const viewport = page.viewportSize();
    if (box === null || viewport === null) {
      outside.push(`item ${i}: no tooltip`);
      continue;
    }
    if (box.x < 0 || box.x + box.width > viewport.width || box.y < 0) {
      outside.push(`item ${i}: x ${Math.round(box.x)} to ${Math.round(box.x + box.width)}`);
    }
    if (SECTION_DIR !== undefined) {
      await page.screenshot({ path: `${SECTION_DIR}/item-tip-${viewport.width}-${i}.png` });
    }
  }
  return { checked: count, outside };
}

async function parseNotRequestedShot(): Promise<Shot> {
  const unparsed = await fixture(9125266122);
  return {
    name: 'parse-not-requested-1440',
    path: '/?match=9125266122',
    width: 1440,
    ready: 'Parsing was not requested',
    stub: {
      status: 200,
      body: {
        ...unparsed,
        job: job('done_unparsed', {
          matchId: 9125266122,
          lastError: "parsing was not requested because today's parse allowance is used up",
          parseNotRequested: true,
          retry: {
            allowed: false,
            retryAt: '2026-12-09T00:00:00.000Z',
            reason: "today's parse allowance is used up",
          },
        }),
      },
    },
  };
}

async function main(): Promise<void> {
  const only = new Set(process.argv.slice(2));
  // LIVE_MATCH names a real match being parsed now; its waiting state is shot as it is.
  const live = process.env.LIVE_MATCH;
  const liveShots: Shot[] =
    live === undefined
      ? []
      : [
          {
            name: `live-waiting-${live}-1440`,
            path: `/?match=${live}`,
            width: 1440,
            ready: 'Waiting for OpenDota',
          },
        ];
  const shots = [...SHOTS, await waitingShot(), await parseNotRequestedShot(), ...liveShots].filter(
    (shot) => only.size === 0 || only.has(shot.name),
  );
  await mkdir(OUT, { recursive: true });
  const results: Measured[] = [];
  const browser = await chromium.launch({ headless: true });
  try {
    const context = await browser.newContext({ deviceScaleFactor: 1 });
    for (const shot of shots) {
      const page = await context.newPage();
      try {
        const messages: string[] = [];
        page.on('console', (message) => {
          if (message.type() === 'error' || message.type() === 'warning') {
            messages.push(`${message.type()}: ${message.text()}`);
          }
        });
        page.on('pageerror', (error) => messages.push(`pageerror: ${error.message}`));
        if (shot.block !== undefined) await page.route(shot.block, (route) => route.abort());
        const { stub } = shot;
        if (stub === 'hang') await page.route('**/api/matches**', () => undefined);
        else if (stub !== undefined) {
          await page.route('**/api/matches**', (route) => {
            // Patch notes come from the real API, for the matches the stubs borrow.
            if (route.request().url().endsWith('/patch-notes')) return route.continue();
            const method = route.request().method();
            const reply = isAnswer(stub) ? stub : method === 'POST' ? stub.POST : stub.GET;
            return route.fulfill({
              status: reply.status,
              contentType: 'application/json',
              body: typeof reply.body === 'string' ? reply.body : JSON.stringify(reply.body),
            });
          });
        }
        await page.setViewportSize({ width: shot.width, height: 900 });
        await page.goto(`${BASE}${shot.path}`, {
          waitUntil: stub === 'hang' ? 'domcontentloaded' : 'networkidle',
        });
        await page.getByText(shot.ready).first().waitFor({ timeout: 20000 });
        for (const target of shot.click ?? []) {
          await page.locator(target).first().click();
        }
        if (shot.after !== undefined) {
          await page.getByText(shot.after).first().waitFor({ timeout: 20000 });
        }
        await loadAll(page);
        const measured = await measure(page);
        await page.screenshot({ path: `${OUT}${shot.name}.png`, fullPage: true });
        if (SECTION_DIR !== undefined) {
          await page.evaluate(() => window.scrollTo(0, 0));
          await page.screenshot({ path: `${SECTION_DIR}/${shot.name}-top.png` });
          const parts = page.locator(
            '.match-head, .report > section, .landing, .status-block, .patch-index, .patch-page',
          );
          for (let i = 0; i < (await parts.count()); i += 1) {
            await parts.nth(i).screenshot({ path: `${SECTION_DIR}/${shot.name}-${i}.png` });
          }
        }
        let probe: unknown;
        try {
          if (shot.probe === 'tabs') probe = await tabOrder(page);
          if (shot.probe === 'tooltips') probe = await tooltipBounds(page);
          if (shot.probe === 'items') probe = await itemTooltips(page);
          if (shot.probe === 'radar') probe = await radarLabels(page);
        } catch (error) {
          probe = { failed: error instanceof Error ? error.message.split('\n')[0] : String(error) };
        }
        results.push({ name: shot.name, ...measured, console: messages, probe });
      } catch (error) {
        const message = error instanceof Error ? error.message.split('\n')[0] : String(error);
        results.push({ name: shot.name, failed: message } as unknown as Measured);
      } finally {
        await page.close();
      }
    }
  } finally {
    await browser.close();
  }
  console.log(JSON.stringify(results, null, 2));
}

await main();
