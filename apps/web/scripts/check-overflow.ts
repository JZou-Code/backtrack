// Opens every page state the screenshot script knows, one at a time in one headless Chromium, and
// resizes the window from 320 to 1600 pixels wide. At each width the page must not scroll
// sideways. Reviews and questions come from the fixtures, as in the screenshot script, so no model
// run starts. Run with the dev servers up:
//   npm run check:overflow -w apps/web -- [--step 16] [--from 320] [--to 1600] [state ...]
// A state is a shot's name without its width, such as report-8855104859 or patches.
import { chromium, type Page } from 'playwright';
import { allShots, guardModelRoutes, openShot, type Shot } from './screenshots.ts';

interface Overflow {
  width: number;
  sidewaysPx: number;
  culprits: string[];
}

interface Result {
  state: string;
  failed?: string;
  overflows: Overflow[];
}

function stateName(shot: Shot): string {
  return shot.name.replace(/-\d+$/, '');
}

// One shot for each state, the first the screenshot script lists. Live model shots are left out.
function statesOf(shots: readonly Shot[], only: ReadonlySet<string>): Shot[] {
  const seen = new Map<string, Shot>();
  for (const shot of shots) {
    const name = stateName(shot);
    if (shot.live === true || seen.has(name)) continue;
    if (only.size > 0 && !only.has(name)) continue;
    seen.set(name, shot);
  }
  return [...seen.values()];
}

// Waits for the resize to reach React: the ResizeObserver callbacks, the render, a paint.
async function settle(page: Page): Promise<void> {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve, 30))),
      ),
  );
}

async function sideways(page: Page): Promise<Omit<Overflow, 'width'>> {
  return page.evaluate(() => {
    const root = document.documentElement;
    const width = root.clientWidth;
    const sidewaysPx = root.scrollWidth - width;
    if (sidewaysPx <= 0) return { sidewaysPx, culprits: [] };
    // Content past the edge of its own scroll area, such as the scoreboard, does not count. No
    // named functions in here: tsx would wrap them in a helper the page does not have.
    const over = [...document.querySelectorAll('body *')].filter((el) => {
      if (el.getBoundingClientRect().right <= width + 0.5) return false;
      for (let up = el.parentElement; up !== null && up !== document.body; up = up.parentElement) {
        if (getComputedStyle(up).overflowX !== 'visible') return false;
      }
      return true;
    });
    const outermost = over.filter(
      (el) => el.parentElement === null || !over.includes(el.parentElement),
    );
    return {
      sidewaysPx,
      culprits: outermost
        .slice(0, 4)
        .map(
          (el) => `${el.tagName.toLowerCase()}${[...el.classList].map((c) => `.${c}`).join('')}`,
        ),
    };
  });
}

interface Args {
  step: number;
  from: number;
  to: number;
  only: Set<string>;
}

function parseArgs(args: readonly string[]): Args {
  const parsed: Args = { step: 16, from: 320, to: 1600, only: new Set() };
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i] ?? '';
    const option = /^--(step|from|to)$/.exec(arg)?.[1] as 'step' | 'from' | 'to' | undefined;
    if (option === undefined) {
      parsed.only.add(arg);
      continue;
    }
    const value = Number(args[i + 1]);
    if (!Number.isInteger(value) || value < 1)
      throw new Error(`${arg} takes a whole number of pixels`);
    parsed[option] = value;
    i += 1;
  }
  return parsed;
}

async function main(): Promise<void> {
  const { step, from, to, only } = parseArgs(process.argv.slice(2));
  const states = statesOf(await allShots(), only);
  const widths: number[] = [];
  for (let width = from; width <= to; width += step) widths.push(width);
  const started = Date.now();
  const results: Result[] = [];
  const browser = await chromium.launch({ headless: true });
  try {
    const context = await browser.newContext({ deviceScaleFactor: 1 });
    await guardModelRoutes(context, []);
    for (const shot of states) {
      const page = await context.newPage();
      const result: Result = { state: stateName(shot), overflows: [] };
      try {
        await openShot(page, shot);
        for (const width of widths) {
          await page.setViewportSize({ width, height: 900 });
          await settle(page);
          const found = await sideways(page);
          if (found.sidewaysPx > 0) result.overflows.push({ width, ...found });
        }
      } catch (error) {
        result.failed =
          error instanceof Error ? (error.message.split('\n')[0] ?? '') : String(error);
      } finally {
        await page.close();
      }
      results.push(result);
      const verdict =
        result.failed !== undefined
          ? `could not open: ${result.failed}`
          : result.overflows.length === 0
            ? 'no sideways scroll'
            : `scrolls sideways at ${result.overflows.map((o) => `${o.width} (${o.sidewaysPx} px, ${o.culprits.join(' ')})`).join('; ')}`;
      console.log(`${result.state}: ${verdict}`);
    }
  } finally {
    await browser.close();
  }
  const bad = results.filter((r) => r.failed !== undefined || r.overflows.length > 0);
  const seconds = Math.round((Date.now() - started) / 1000);
  console.log(
    `${results.length} states at ${widths.length} widths (${from} to ${to}, every ${step} px) in ${seconds} s: ${bad.length === 0 ? 'none scrolls sideways' : `${bad.length} with a problem`}`,
  );
  if (bad.length > 0) process.exitCode = 1;
}

await main();
