import type { MatchView } from '@dota-postgame/shared';

type Images = MatchView['images'];

export function heroPortrait(images: Images, heroId: number): string | undefined {
  return images.heroes[String(heroId)]?.portrait;
}

export function heroIcon(images: Images, heroId: number): string | undefined {
  return images.heroes[String(heroId)]?.icon;
}

export function itemImage(images: Images, key: string | null): string | undefined {
  return key === null ? undefined : images.items[key];
}
