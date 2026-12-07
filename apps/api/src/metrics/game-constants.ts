import { z } from 'zod';

export interface HeroInfo {
  id: number;
  // The unit name used in logs, such as npc_dota_hero_lion.
  unitName: string;
  localizedName: string;
  // Paths on Valve's CDN, such as /apps/dota2/images/dota_react/heroes/lion.png?
  img: string | null;
  icon: string | null;
}

export interface ItemInfo {
  id: number | null;
  // The key used in purchase logs, such as black_king_bar.
  key: string;
  name: string;
  cost: number | null;
  qual: string | null;
  components: string[];
  // A path on Valve's CDN, such as /apps/dota2/images/dota_react/items/blink.png?t=1593393829403
  img: string | null;
  // Whether the item has an active or passive ability of its own, not only stats.
  hasAbility: boolean;
}

export interface GameConstants {
  // The patch the snapshot was taken for. null when there is no snapshot.
  patchNumber: string | null;
  heroesById: ReadonlyMap<number, HeroInfo>;
  heroesByUnitName: ReadonlyMap<string, HeroInfo>;
  itemsByKey: ReadonlyMap<string, ItemInfo>;
  itemsById: ReadonlyMap<number, ItemInfo>;
  // Item keys that some other item is built from.
  componentKeys: ReadonlySet<string>;
  // Valve's ability ids to ability names, from the ability_ids and abilities constants. Empty
  // when either is not stored.
  abilityNames: ReadonlyMap<number, string>;
}

export const EMPTY_CONSTANTS: GameConstants = {
  patchNumber: null,
  heroesById: new Map(),
  heroesByUnitName: new Map(),
  itemsByKey: new Map(),
  itemsById: new Map(),
  componentKeys: new Set(),
  abilityNames: new Map(),
};

const heroesSchema = z.record(
  z.string(),
  z.looseObject({
    id: z.number(),
    name: z.string(),
    localized_name: z.string().nullish(),
    img: z.string().nullish().catch(null),
    icon: z.string().nullish().catch(null),
  }),
);

const itemsSchema = z.record(
  z.string(),
  z.looseObject({
    id: z.number().nullish(),
    dname: z.string().nullish(),
    cost: z.number().nullish(),
    qual: z.string().nullish(),
    components: z.array(z.string()).nullish().catch(null),
    img: z.string().nullish().catch(null),
    // Files built since May 2024 list an item's abilities; older ones say active and passive.
    abilities: z.array(z.unknown()).nullish().catch(null),
    active: z.array(z.unknown()).nullish().catch(null),
    passive: z.array(z.unknown()).nullish().catch(null),
  }),
);

// Reads OpenDota's heroes and items constants, as stored in the snapshot blobs.
// ability_ids maps a numeric id to an ability name; abilities maps the name to its display name.
const abilityIdsSchema = z.record(z.string(), z.string()).catch({});
const abilitiesSchema = z
  .record(z.string(), z.looseObject({ dname: z.string().nullish().catch(null) }).catch({}))
  .catch({});

function abilityNamesOf(abilityIdsBody: unknown, abilitiesBody: unknown): Map<number, string> {
  const names = new Map<number, string>();
  const abilities = abilitiesSchema.parse(abilitiesBody);
  for (const [id, key] of Object.entries(abilityIdsSchema.parse(abilityIdsBody))) {
    const name = abilities[key]?.dname;
    if (/^\d+$/.test(id) && typeof name === 'string' && name !== '') names.set(Number(id), name);
  }
  return names;
}

export function parseGameConstants(
  patchNumber: string,
  heroesBody: unknown,
  itemsBody: unknown,
  abilityIdsBody: unknown = {},
  abilitiesBody: unknown = {},
): GameConstants {
  const heroes = Object.values(heroesSchema.parse(heroesBody)).map((hero): HeroInfo => ({
    id: hero.id,
    unitName: hero.name,
    localizedName: hero.localized_name ?? hero.name,
    img: hero.img ?? null,
    icon: hero.icon ?? null,
  }));
  const items = Object.entries(itemsSchema.parse(itemsBody)).map(([key, item]): ItemInfo => ({
    id: item.id ?? null,
    key,
    name: item.dname ?? key,
    cost: item.cost ?? null,
    qual: item.qual ?? null,
    components: item.components ?? [],
    img: item.img ?? null,
    hasAbility: [item.abilities, item.active, item.passive].some((list) => (list ?? []).length > 0),
  }));
  return {
    patchNumber,
    heroesById: new Map(heroes.map((hero) => [hero.id, hero])),
    heroesByUnitName: new Map(heroes.map((hero) => [hero.unitName, hero])),
    itemsByKey: new Map(items.map((item) => [item.key, item])),
    itemsById: new Map(items.flatMap((item) => (item.id === null ? [] : [[item.id, item]]))),
    componentKeys: new Set(items.flatMap((item) => item.components)),
    abilityNames: abilityNamesOf(abilityIdsBody, abilitiesBody),
  };
}

export function heroName(constants: GameConstants, heroId: number): string {
  return constants.heroesById.get(heroId)?.localizedName ?? `hero ${heroId}`;
}

export const STEAM_CDN = 'https://cdn.cloudflare.steamstatic.com';

// The constants give paths on Valve's CDN, such as /apps/dota2/images/dota_react/items/blink.png?t=1
export function cdnUrl(path: string | null): string | null {
  return path !== null && path.startsWith('/') ? `${STEAM_CDN}${path}` : null;
}
