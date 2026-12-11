// Opens the running web page in one headless Chromium, takes full-page screenshots of each
// state into docs/screenshots, and prints what it measured: sideways overflow, broken images,
// console messages, tab order and tooltip bounds. Run with the dev servers up:
//   npm run screenshots -w apps/web -- [name ...]
import { mkdir, readFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium, type BrowserContext, type Page } from 'playwright';

const BASE = process.env.BASE_URL ?? 'http://localhost:5180';
// When set, each section of a page is also saved here on its own, for a closer look.
const SECTION_DIR = process.env.SECTION_DIR;
const OUT = fileURLToPath(new URL('../../../docs/screenshots/', import.meta.url));

export interface Shot {
  name: string;
  path: string;
  width: number;
  // Waits for this text before measuring.
  ready: string;
  // Image requests matching this glob are refused, to show the fallback.
  block?: string;
  probe?: 'tabs' | 'tooltips' | 'items' | 'radar' | 'review';
  // CSS selectors clicked, in order, after the page is ready and before the screenshot.
  click?: string[];
  // A CSS selector given keyboard focus after the clicks, such as a help button whose note then
  // stays open while the page scrolls for the screenshot.
  focus?: string;
  // Saves only what is on the screen right after the clicks, for a highlight that settles.
  viewportOnly?: boolean;
  // Saves only this element, after the clicks.
  element?: string;
  // Saves the part of the page from the top of the first element to the bottom of the second.
  span?: [string, string];
  // Answers the review request with this, or never when 'hang'; the rest of the page is real.
  reviewStub?: Answer | 'hang';
  // Answers every question with this.
  questionStub?: Answer;
  // Text typed into fields, as selector and text, before the clicks.
  fill?: [string, string][];
  // Waits for this text after the clicks.
  after?: string;
  // Waits for this selector after the clicks.
  afterSelector?: string;
  // Sends review and question requests to the real API. With a key in .env that starts paid model
  // runs, so a live shot runs only when it is named on the command line.
  live?: boolean;
  // How long the ready and after waits may take. Live model shots wait for a model run.
  waitMs?: number;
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

// The sample review of Wraith King, dressed as a model's answer: the shape a model run returns,
// with a cite-only ward chip and the lookups a run would list. For the screenshots only.

// The standard widths: desktop, small laptop, a small laptop or a tablet held sideways, a tablet,
// a phone.
const WIDTHS = [1440, 1280, 1024, 768, 390];

const SHOTS: Shot[] = [
  { name: 'landing-1440', path: '/', width: 1440, ready: 'Read a Dota 2 match' },
  { name: 'landing-390', path: '/', width: 390, ready: 'Read a Dota 2 match' },
  ...WIDTHS.map((width) => ({
    name: `report-${MATCH}-${width}`,
    // Wraith King chosen in the review.
    path: `/?match=${MATCH}&player=2`,
    width,
    ready: 'How the game went',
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
    ready: 'How the game went',
    probe: 'tabs',
  },
  {
    name: `report-${MATCH}-image-blocked-1440`,
    path: `/?match=${MATCH}`,
    width: 1440,
    ready: 'How the game went',
    block: '**/heroes/lion.png*',
  },
  ...WIDTHS.map((width) => ({
    name: `report-9124853730-${width}`,
    path: '/?match=9124853730',
    width,
    ready: 'How the game went',
    probe: width === 1280 ? ('radar' as const) : ('review' as const),
  })),
  // The Captains Draft match has no review fixture: its review is answered as unavailable.
  ...[1280, 1024].map((width) => ({
    name: `report-9133317888-${width}`,
    path: '/?match=9133317888',
    width,
    ready: 'How the game went',
    reviewStub: { status: 200, body: { status: 'unavailable', reason: 'no review for this shot' } },
  })),
  ...[1440, 390].map((width) => ({
    name: `review-${MATCH}-chip-${width}`,
    path: `/?match=${MATCH}&player=2`,
    width,
    ready: 'Your game as Wraith King',
    click: ['button[aria-label^="Lane against Shadow Fiend"]'],
    viewportOnly: true,
  })),
  {
    name: `review-${MATCH}-band-1440`,
    path: `/?match=${MATCH}&player=2`,
    width: 1440,
    ready: 'Your game as Wraith King',
    click: ['button[aria-label^="Lead 35:00 to 38:00"]'],
    viewportOnly: true,
  },
  {
    name: `review-${MATCH}-note-1440`,
    path: `/?match=${MATCH}&player=2`,
    width: 1440,
    ready: 'Your game as Wraith King',
    click: ['button[aria-label*="Black King Bar: show the patch note"]'],
    viewportOnly: true,
  },
  {
    name: `review-${MATCH}-marker-390`,
    path: `/?match=${MATCH}&player=2`,
    width: 390,
    ready: 'Your game as Wraith King',
    click: ['[data-turn="3"]'],
    viewportOnly: true,
  },
  {
    name: `help-positions-${MATCH}-1440`,
    path: `/?match=${MATCH}`,
    width: 1440,
    ready: 'By position at the end',
    focus: 'button[aria-label="About the positions"]',
    element: 'section[aria-labelledby="positions-heading"]',
  },
  {
    name: `help-lanes-${MATCH}-390`,
    path: `/?match=${MATCH}`,
    width: 390,
    ready: 'Lanes at 10:00',
    focus: 'button[aria-label="About the lanes"]',
    element: 'section[aria-labelledby="lanes-heading"]',
  },
  ...[1440, 390].map((width) => ({
    name: `wards-${MATCH}-${width}`,
    path: `/?match=${MATCH}`,
    width,
    ready: 'Wards standing in',
    click: ['label:has(input[value="all"])'],
    element: 'section[aria-labelledby="wards-heading"]',
  })),
  // The top of the page and the draft board, for a Captains Mode and a Captains Draft match: one
  // row per team where there is room, a column per team where there is not. The Captains Draft
  // match has no review fixture, so its review is answered as unavailable without a model run.
  ...(['9124853730', '9133317888'] as const).flatMap((id) =>
    WIDTHS.flatMap((width) => {
      const common = {
        path: `/?match=${id}`,
        width,
        ready: 'Picks 1',
        ...(id === '9133317888'
          ? {
              reviewStub: {
                status: 200,
                body: { status: 'unavailable', reason: 'no review for this shot' },
              },
            }
          : {}),
      };
      return [
        {
          ...common,
          name: `top-${id}-${width}`,
          span: ['header.match-head', 'section[aria-labelledby="draft-heading"]'] as [
            string,
            string,
          ],
        },
        {
          ...common,
          name: `draft-${id}-${width}`,
          element: 'section[aria-labelledby="draft-heading"]',
        },
      ];
    }),
  ),
  // The header of an all-pick match, with its bans in one line, and of the unparsed turbo match,
  // which has none.
  ...['8855104859', '9125266122'].flatMap((id) =>
    WIDTHS.map((width) => ({
      name: `top-${id}-${width}`,
      path: `/?match=${id}`,
      width,
      ready: 'kills',
      element: 'header.match-head',
    })),
  ),
  // Live model shots: they need the model key in .env and spend model runs, and the running
  // shot shows a real run only when the review is not cached. Run them by name, in this order:
  // the running shot starts the run, the next ones wait for it.
  {
    name: `review-${MATCH}-running-1440`,
    live: true,
    path: `/?match=${MATCH}&player=2`,
    width: 1440,
    ready: 'Writing the review',
    element: '.review',
  },
  {
    name: `review-${MATCH}-model-1440`,
    live: true,
    path: `/?match=${MATCH}&player=2`,
    width: 1440,
    ready: 'Written by the model',
    waitMs: 120_000,
    element: '.review',
  },
  {
    name: `review-${MATCH}-model-chip-1440`,
    live: true,
    path: `/?match=${MATCH}&player=2`,
    width: 1440,
    ready: 'Written by the model',
    waitMs: 120_000,
    click: ['.review button.chip-teamfight'],
    viewportOnly: true,
  },
  {
    name: `review-${MATCH}-model-question-390`,
    live: true,
    path: `/?match=${MATCH}&player=2`,
    width: 390,
    ready: 'Written by the model',
    waitMs: 120_000,
    fill: [['.ask-form input', 'How did my lane go?']],
    click: ['.ask-form button'],
    afterSelector: '.answers .answer .lookups',
    element: '.ask',
  },
  {
    name: `review-${MATCH}-failed-1440`,
    path: `/?match=${MATCH}&player=2`,
    width: 1440,
    ready: 'could not write this review',
    reviewStub: { status: 200, body: { status: 'failed', reason: 'the model API answered 529' } },
    element: '.review',
  },
  {
    name: `review-${MATCH}-limited-390`,
    path: `/?match=${MATCH}&player=2`,
    width: 390,
    ready: 'not written now',
    reviewStub: {
      status: 200,
      body: {
        status: 'limited',
        message: "today's model budget is used up",
        retryAt: '2026-12-09T00:00:00.000Z',
      },
    },
    element: '.review',
  },
  ...[1440, 390].map((width) => ({
    name: `review-${MATCH}-question-${width}`,
    path: `/?match=${MATCH}&player=2`,
    width,
    ready: 'Your game as Wraith King',
    click: ['.ask-suggestions button'],
    after: 'Looked up',
    element: '.review',
  })),
  {
    name: 'basic-9125267501-1440',
    path: '/?match=9125267501',
    width: 1440,
    ready: 'Only the basic data',
  },
  ...[1440, 1280, 768, 390].map((width) => ({
    name: `unparsed-9125266122-${width}`,
    path: '/?match=9125266122',
    width,
    ready: 'Only the basic data',
  })),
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
    const scrollers = [...document.querySelectorAll('.table-scroll, .draft-frame')];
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

// The review section: its turning point markers inside the chart and apart, and nothing in the
// section wider than it.
async function reviewProbe(page: Page): Promise<{
  markers: number;
  markersOutside: number;
  markersOverlapping: number;
  wideInReview: string[];
  heroChoices: number;
}> {
  return page.evaluate(() => {
    const svg = document.querySelector('.game-chart svg')?.getBoundingClientRect();
    const dots = [...document.querySelectorAll('.turn-dot')].map((dot) =>
      dot.getBoundingClientRect(),
    );
    const outside = dots.filter(
      (box) =>
        svg === undefined || box.left < svg.left || box.right > svg.right || box.top < svg.top,
    ).length;
    let overlapping = 0;
    dots.forEach((a, i) => {
      dots.slice(i + 1).forEach((b) => {
        if (!(a.right <= b.left || b.right <= a.left)) overlapping += 1;
      });
    });
    const review = document.querySelector('.review')?.getBoundingClientRect();
    const wide = [...document.querySelectorAll('.review *')]
      .filter((el) => {
        const box = el.getBoundingClientRect();
        return review !== undefined && box.width > 0 && box.right > review.right + 1;
      })
      .slice(0, 6)
      .map((el) => `${el.tagName.toLowerCase()}.${el.className.toString().split(' ')[0] ?? ''}`);
    return {
      markers: dots.length,
      markersOutside: outside,
      markersOverlapping: overlapping,
      wideInReview: wide,
      heroChoices: document.querySelectorAll('.hero-choice').length,
    };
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

type Draft = { applies: boolean; value?: { order: string; entries: Record<string, unknown>[] } };

// The all-pick match with 34 bans: real heroes from the stored fixtures, with their portraits, so
// the header's ban line is shown folded, at a size no stored match has.
async function manyBansShots(): Promise<Shot[]> {
  const base = await fixture(8855104859);
  const others = await Promise.all([9124853730, 9125266122].map((id) => fixture(id)));
  const heroes = new Map<number, string>();
  const images: Record<string, unknown> = {};
  for (const state of [base, ...others]) {
    const match = state.match as { images: { heroes: Record<string, unknown> } };
    Object.assign(images, match.images.heroes);
    const draft = (state.metrics as { draft: Draft }).draft;
    for (const entry of draft.value?.entries ?? []) {
      heroes.set(entry.heroId as number, entry.heroName as string);
    }
  }
  const metrics = base.metrics as { draft: Draft };
  const picks = (metrics.draft.value?.entries ?? []).filter((e) => e.kind === 'pick');
  const pickIds = new Set(picks.map((e) => e.heroId));
  const bans = [...heroes]
    .filter(([id]) => !pickIds.has(id))
    .slice(0, 34)
    .map(([heroId, heroName], i) => ({
      order: picks.length + i,
      side: null,
      kind: 'ban',
      heroId,
      heroName,
      played: false,
    }));
  const match = base.match as { images: Record<string, unknown> };
  const state = {
    ...base,
    match: { ...match, images: { ...match.images, heroes: images } },
    metrics: {
      ...(base.metrics as object),
      draft: { applies: true, value: { order: 'listed', entries: [...picks, ...bans] } },
    },
  };
  return [1440, 768, 390].map((width) => ({
    name: `top-bans-${bans.length}-${width}`,
    path: '/?match=8855104859',
    width,
    ready: `+${bans.length - 16} more`,
    element: 'header.match-head',
    stub: { GET: { status: 200, body: state }, POST: { status: 405, body: {} } },
  }));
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

// Model spend guard: every review and question request in every page is answered from the
// sample fixtures in src/features/match/fixtures, never by the API, because with a key in .env the
// API answers a review with a paid model run. review-<match>.json is the review without a player,
// review-<match>-<slot>.json with one, answer-<match>-<slot>-<questionId>.json an answer. A request
// with no fixture is refused and fails its shot. Only a shot marked live reaches the API.
const REVIEW_ROUTE = /\/api\/matches\/\d+\/review(\?player=\d+)?$/;
const QUESTION_ROUTE = /\/api\/matches\/\d+\/review\/questions$/;

async function fixtureText(name: string): Promise<string | null> {
  try {
    return await readFile(new URL(`${name}.json`, FIXTURES), 'utf8');
  } catch {
    return null;
  }
}

export async function guardModelRoutes(context: BrowserContext, missing: string[]): Promise<void> {
  const refuse = (what: string) => {
    missing.push(what);
    return { status: 599, contentType: 'application/json', body: '{"error":"no fixture"}' };
  };
  await context.route(REVIEW_ROUTE, async (route) => {
    const url = new URL(route.request().url());
    const matchId = /\/matches\/(\d+)\//.exec(url.pathname)?.[1] ?? '';
    const slot = url.searchParams.get('player');
    const name = slot === null ? `review-${matchId}` : `review-${matchId}-${slot}`;
    const body = await fixtureText(name);
    await route.fulfill(
      body === null ? refuse(name) : { status: 200, contentType: 'application/json', body },
    );
  });
  await context.route(QUESTION_ROUTE, async (route) => {
    const matchId = /\/matches\/(\d+)\//.exec(route.request().url())?.[1] ?? '';
    const request = (route.request().postDataJSON() ?? {}) as {
      playerSlot?: number | null;
      questionId?: string | null;
    };
    const name = `answer-${matchId}-${request.playerSlot ?? 'match'}-${request.questionId ?? 'free'}`;
    const body = await fixtureText(name);
    await route.fulfill(
      body === null ? refuse(name) : { status: 200, contentType: 'application/json', body },
    );
  });
}

// Every shot the script knows. LIVE_MATCH names a real match being parsed now; its waiting state
// is shot as it is.
export async function allShots(live = process.env.LIVE_MATCH): Promise<Shot[]> {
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
  return [
    ...SHOTS,
    await waitingShot(),
    await parseNotRequestedShot(),
    ...(await manyBansShots()),
    ...liveShots,
  ];
}

// Opens a shot's page in its state: its stubs, the viewport, the ready text, then its fills,
// clicks and focus. The context must already have guardModelRoutes.
export async function openShot(page: Page, shot: Shot): Promise<void> {
  if (shot.block !== undefined) await page.route(shot.block, (route) => route.abort());
  const { stub } = shot;
  if (stub === 'hang') await page.route('**/api/matches**', () => undefined);
  else if (stub !== undefined) {
    await page.route('**/api/matches**', (route) => {
      const url = route.request().url();
      // Reviews go on to the guard; patch notes come from the real API, for the matches the
      // stubs borrow.
      if (/\/review(\?|\/|$)/.test(url)) return route.fallback();
      if (url.endsWith('/patch-notes')) return route.continue();
      const method = route.request().method();
      const reply = isAnswer(stub) ? stub : method === 'POST' ? stub.POST : stub.GET;
      return route.fulfill({
        status: reply.status,
        contentType: 'application/json',
        body: typeof reply.body === 'string' ? reply.body : JSON.stringify(reply.body),
      });
    });
  }
  // Page routes answer before the context's guard: a live shot lets reviews through.
  if (shot.live === true) {
    await page.route(REVIEW_ROUTE, (route) => route.continue());
    await page.route(QUESTION_ROUTE, (route) => route.continue());
  }
  // Registered after the match stub, so they answer first.
  const { reviewStub, questionStub } = shot;
  if (reviewStub !== undefined) {
    await page.route(/\/api\/matches\/\d+\/review(\?player=\d+)?$/, (route) =>
      reviewStub === 'hang'
        ? undefined
        : route.fulfill({
            status: reviewStub.status,
            contentType: 'application/json',
            body: JSON.stringify(reviewStub.body),
          }),
    );
  }
  if (questionStub !== undefined) {
    await page.route(/\/review\/questions$/, (route) =>
      route.fulfill({
        status: questionStub.status,
        contentType: 'application/json',
        body: JSON.stringify(questionStub.body),
      }),
    );
  }
  await page.setViewportSize({ width: shot.width, height: 900 });
  await page.goto(`${BASE}${shot.path}`, {
    waitUntil: stub === 'hang' || reviewStub === 'hang' ? 'domcontentloaded' : 'networkidle',
  });
  await page
    .getByText(shot.ready)
    .first()
    .waitFor({ timeout: shot.waitMs ?? 20000 });
  if (shot.viewportOnly === true || shot.element !== undefined) await loadAll(page);
  for (const [selector, text] of shot.fill ?? []) {
    await page.locator(selector).first().fill(text);
  }
  for (const target of shot.click ?? []) {
    await page.locator(target).first().click();
  }
  if (shot.focus !== undefined) await page.locator(shot.focus).first().focus();
  if (shot.after !== undefined) {
    await page
      .getByText(shot.after)
      .first()
      .waitFor({ timeout: shot.waitMs ?? 20000 });
  }
  if (shot.afterSelector !== undefined) {
    await page
      .locator(shot.afterSelector)
      .first()
      .waitFor({ timeout: shot.waitMs ?? 20000 });
  }
}

async function main(): Promise<void> {
  const only = new Set(process.argv.slice(2));
  const all = await allShots();
  // A live shot spends a model run, so a run with no names leaves it out.
  const shots = all.filter((shot) => (only.size === 0 ? shot.live !== true : only.has(shot.name)));
  const skipped = all.filter((shot) => only.size === 0 && shot.live === true);
  if (skipped.length > 0) {
    console.log(
      `live model shots left out (name them to take them): ${skipped.map((s) => s.name).join(', ')}`,
    );
  }
  await mkdir(OUT, { recursive: true });
  const results: Measured[] = [];
  const browser = await chromium.launch({ headless: true });
  try {
    const context = await browser.newContext({ deviceScaleFactor: 1 });
    const missing: string[] = [];
    await guardModelRoutes(context, missing);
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
        missing.length = 0;
        await openShot(page, shot);
        if (shot.viewportOnly === true || shot.element !== undefined) {
          // The pointer stays where it clicked and would hover what scrolls under it.
          await page.mouse.move(1, 1);
          // The smooth scroll to the target takes a moment; the mark lasts 2.6 seconds.
          await page.waitForTimeout(900);
        } else {
          await loadAll(page);
        }
        const measured = await measure(page);
        if (shot.span !== undefined) {
          const [from, to] = await Promise.all(
            shot.span.map((selector) => page.locator(selector).first().boundingBox()),
          );
          if (from === null || from === undefined || to === null || to === undefined) {
            throw new Error(`no ${shot.span.join(' or ')}`);
          }
          const top = await page.evaluate(() => window.scrollY);
          await page.screenshot({
            path: `${OUT}${shot.name}.png`,
            fullPage: true,
            clip: { x: 0, y: from.y + top, width: shot.width, height: to.y + to.height - from.y },
          });
        } else if (shot.element !== undefined) {
          await page
            .locator(shot.element)
            .first()
            .screenshot({ path: `${OUT}${shot.name}.png` });
        } else {
          await page.screenshot({
            path: `${OUT}${shot.name}.png`,
            fullPage: shot.viewportOnly !== true,
          });
        }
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
          if (shot.probe === 'review') probe = await reviewProbe(page);
        } catch (error) {
          probe = { failed: error instanceof Error ? error.message.split('\n')[0] : String(error) };
        }
        if (missing.length > 0) {
          throw new Error(
            `no review fixture, so nothing was sent to the API: ${missing.join(', ')}`,
          );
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

// Run as a script, not when check-overflow.ts imports the shots.
if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
