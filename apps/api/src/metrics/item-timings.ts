import type { GameConstants, ItemInfo } from './game-constants.ts';
import {
  applies,
  notApplicable,
  type Block,
  type ItemTiming,
  type ItemTimingMetrics,
} from './types.ts';

export const MAJOR_ITEM_MIN_COST = 2000;

const WARDS = new Set(['ward_observer', 'ward_sentry', 'ward_dispenser']);

interface Purchase {
  time: number;
  key: string;
}

// Every item the given item is built from, at any depth.
function allComponents(
  constants: GameConstants,
  key: string,
  seen = new Set<string>(),
): Set<string> {
  for (const component of constants.itemsByKey.get(key)?.components ?? []) {
    if (seen.has(component)) continue;
    seen.add(component);
    allComponents(constants, component, seen);
  }
  return seen;
}

// A component bought for its stats alone: built from nothing, built into something else, and
// with no ability of its own, such as Sacred Relic or Reaver. Blink Dagger is built into the
// upgraded Blinks but has its own ability, so it is not one.
export function isPureComponent(item: ItemInfo, constants: GameConstants): boolean {
  return item.components.length === 0 && constants.componentKeys.has(item.key) && !item.hasAbility;
}

function isMajorCandidate(item: ItemInfo, threshold: number, constants: GameConstants): boolean {
  return (
    item.cost !== null &&
    item.cost >= threshold &&
    !item.key.startsWith('recipe_') &&
    !(item.qual ?? '').includes('consumable') &&
    !WARDS.has(item.key) &&
    !isPureComponent(item, constants)
  );
}

// The first purchase of each major item. An item is left out when the player later bought an
// item built from it, and a pure component is always left out.
export function itemTimings(
  purchaseLog: readonly Purchase[] | null | undefined,
  constants: GameConstants,
  threshold = MAJOR_ITEM_MIN_COST,
): Block<ItemTimingMetrics> {
  if (purchaseLog === null || purchaseLog === undefined) {
    return notApplicable('series missing: purchase_log');
  }
  if (constants.itemsByKey.size === 0) return notApplicable('no items constants stored');

  const purchases = [...purchaseLog].sort((a, b) => a.time - b.time);
  const notInConstants = [
    ...new Set(purchases.filter((p) => !constants.itemsByKey.has(p.key)).map((p) => p.key)),
  ].sort();

  const firstPurchase = new Map<string, number>();
  for (const purchase of purchases) {
    if (!firstPurchase.has(purchase.key)) firstPurchase.set(purchase.key, purchase.time);
  }

  const timings: ItemTiming[] = [];
  for (const [key, time] of firstPurchase) {
    const item = constants.itemsByKey.get(key);
    if (item === undefined || item.cost === null || !isMajorCandidate(item, threshold, constants))
      continue;
    const builtInto = purchases.some(
      (later) =>
        later.time >= time && later.key !== key && allComponents(constants, later.key).has(key),
    );
    if (builtInto) continue;
    timings.push({ key, name: item.name, cost: item.cost, time });
  }
  timings.sort((a, b) => a.time - b.time || a.key.localeCompare(b.key));
  return applies({ costThreshold: threshold, items: timings, notInConstants });
}
