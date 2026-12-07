import { describe, expect, it } from 'vitest';
import { EMPTY_CONSTANTS } from './game-constants.ts';
import { isPureComponent, itemTimings, MAJOR_ITEM_MIN_COST } from './item-timings.ts';
import { TEST_CONSTANTS } from './test-match.ts';

const at = (time: number, key: string) => ({ time, key });

function keys(log: { time: number; key: string }[], threshold?: number): string[] {
  const result = itemTimings(log, TEST_CONSTANTS, threshold);
  return result.applies ? result.value.items.map((item) => item.key) : [result.reason];
}

describe('itemTimings', () => {
  it('lists the first purchase of each item at or over the cost threshold, by time', () => {
    const result = itemTimings(
      [at(900, 'ultimate_scepter'), at(600, 'blink'), at(1200, 'blink'), at(-89, 'tango')],
      TEST_CONSTANTS,
    );

    expect(result).toEqual({
      applies: true,
      value: {
        costThreshold: MAJOR_ITEM_MIN_COST,
        items: [
          { key: 'blink', name: 'Blink Dagger', cost: 2250, time: 600 },
          { key: 'ultimate_scepter', name: "Aghanim's Scepter", cost: 4200, time: 900 },
        ],
        notInConstants: [],
      },
    });
  });

  it('leaves out items under the threshold', () => {
    expect(keys([at(100, 'glimmer_cape')])).toEqual([]);
    expect(keys([at(100, 'glimmer_cape')], 1900)).toEqual(['glimmer_cape']);
  });

  it('leaves out recipes, consumables and wards even when they cost enough', () => {
    expect(
      keys([at(1, 'recipe_black_king_bar'), at(2, 'moon_shard'), at(3, 'ward_dispenser')]),
    ).toEqual([]);
  });

  it('leaves out a component the player went on to build into a bigger item', () => {
    expect(keys([at(600, 'yasha'), at(900, 'sange'), at(1000, 'sange_and_yasha')])).toEqual([
      'sange_and_yasha',
    ]);
  });

  it('follows components more than one step down', () => {
    expect(keys([at(600, 'blink'), at(1500, 'overwhelming_blink')])).toEqual([
      'overwhelming_blink',
    ]);
  });

  it('keeps a component when the bigger item was bought before it, not after', () => {
    expect(keys([at(600, 'sange_and_yasha'), at(900, 'yasha')])).toEqual([
      'sange_and_yasha',
      'yasha',
    ]);
  });

  it('keeps an item that is a component of something the player never finished', () => {
    expect(keys([at(600, 'blink'), at(700, 'yasha')])).toEqual(['blink', 'yasha']);
  });

  it('leaves out a pure component such as Reaver, but keeps Blink Dagger, which has an ability', () => {
    expect(keys([at(600, 'blink'), at(700, 'reaver')])).toEqual(['blink']);
  });

  it('tells a pure component from an end item and from a component with an ability', () => {
    const item = (key: string) => {
      const found = TEST_CONSTANTS.itemsByKey.get(key);
      if (found === undefined) throw new Error(key);
      return found;
    };

    expect(isPureComponent(item('reaver'), TEST_CONSTANTS)).toBe(true);
    expect(isPureComponent(item('blink'), TEST_CONSTANTS)).toBe(false);
    expect(isPureComponent(item('ultimate_scepter'), TEST_CONSTANTS)).toBe(false);
    expect(isPureComponent(item('yasha'), TEST_CONSTANTS)).toBe(false);
  });

  it('orders items bought at the same second by key', () => {
    expect(keys([at(600, 'ultimate_scepter'), at(600, 'blink')])).toEqual([
      'blink',
      'ultimate_scepter',
    ]);
  });

  it('lists purchases the constants do not know', () => {
    const result = itemTimings(
      [at(5, 'old_item'), at(6, 'old_item'), at(7, 'blink')],
      TEST_CONSTANTS,
    );

    expect(result.applies && result.value.notInConstants).toEqual(['old_item']);
  });

  it('says when the purchase log or the item constants are missing', () => {
    expect(itemTimings(null, TEST_CONSTANTS)).toEqual({
      applies: false,
      reason: 'series missing: purchase_log',
    });
    expect(itemTimings([at(1, 'blink')], EMPTY_CONSTANTS)).toEqual({
      applies: false,
      reason: 'no items constants stored',
    });
  });
});
