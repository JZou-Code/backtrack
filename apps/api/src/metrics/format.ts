import type {
  Block,
  FirstBlood,
  ItemRef,
  LaneMark,
  LeadMetrics,
  MatchMetrics,
  MinuteMark,
  PlayerMetrics,
  SideValues,
  TowerLoss,
} from './types.ts';

// Game time as m:ss. Negative times come before the horn.
export function clock(seconds: number): string {
  const sign = seconds < 0 ? '-' : '';
  const total = Math.abs(Math.round(seconds));
  return `${sign}${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

export function number(value: number): string {
  const rounded = Math.round(value);
  const digits = String(Math.abs(rounded)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return rounded < 0 ? `-${digits}` : digits;
}

function signed(value: number): string {
  return value > 0 ? `+${number(value)}` : number(value);
}

function minuteLabel(minute: number): string {
  return `${minute}:00`;
}

function block<T>(value: Block<T>, show: (value: T) => string): string {
  return value.applies ? show(value.value) : `not applicable (${value.reason})`;
}

function marks<T>(list: readonly MinuteMark<T>[], show: (value: T) => string): string {
  return list.map((mark) => `${minuteLabel(mark.minute)} ${block(mark.value, show)}`).join('; ');
}

function itemList(items: readonly ItemRef[]): string {
  return items.length === 0 ? 'none' : items.map((item) => item.name).join(', ');
}

function laneMark(mark: LaneMark, sign = false): string {
  const show = sign ? signed : number;
  return `LH ${show(mark.lastHits)}, DN ${show(mark.denies)}, gold ${show(mark.gold)}, xp ${show(mark.xp)}`;
}

function sides(values: SideValues | null, sign = false): string {
  if (values === null) return 'not in the data';
  const show = sign ? signed : number;
  return `Radiant ${show(values.radiant)}, Dire ${show(values.dire)}`;
}

function lead(name: string, metrics: LeadMetrics): string[] {
  const radiant = metrics.largestRadiantLead;
  const dire = metrics.largestDireLead;
  const swing = metrics.largestSwing;
  const deficit = metrics.winner.worstDeficit;
  return [
    `${name} (positive means Radiant ahead)`,
    `  largest Radiant lead: ${radiant === null ? 'never ahead' : `${number(radiant.value)} at ${minuteLabel(radiant.minute)}`}`,
    `  largest Dire lead: ${dire === null ? 'never ahead' : `${number(dire.value)} at ${minuteLabel(dire.minute)}`}`,
    `  lead at ${marks(metrics.marks, signed)}`,
    `  largest change within 5 minutes: ${swing === null ? 'none' : `${signed(swing.change)} from ${minuteLabel(swing.fromMinute)} to ${minuteLabel(swing.toMinute)}`}`,
    `  winner (${metrics.winner.side}) worst deficit: ${deficit === null ? 'never behind' : `${number(deficit.value)} at ${minuteLabel(deficit.minute)}`}; worst share of the total from ${minuteLabel(metrics.winner.fromMinute)}: ${metrics.winner.worstShare === null ? 'never behind' : `${(metrics.winner.worstShare.share * 100).toFixed(1)}% at ${minuteLabel(metrics.winner.worstShare.minute)}`}; behind by more than ${metrics.winner.shareThreshold * 100}%: ${metrics.winner.behindByMoreThanThreshold ? 'yes' : 'no'}`,
  ];
}

function player(metrics: PlayerMetrics): string[] {
  const b = metrics.basic;
  const lines = [
    `  ${metrics.heroName} (slot ${metrics.playerSlot})`,
    `    K/D/A ${b.kills}/${b.deaths}/${b.assists}, LH ${b.lastHits}, DN ${b.denies}, GPM ${b.goldPerMin}, XPM ${b.xpPerMin}, net worth ${number(b.netWorth)}, level ${b.level}, rank tier ${b.rankTier ?? 'none'}, account ${b.accountPublic ? 'public' : 'private'}`,
    `    items: ${itemList(b.items)}; backpack: ${itemList(b.backpack)}; neutral: ${b.neutralItem?.name ?? 'none'}`,
  ];
  lines.push(
    `    laning: ${block(metrics.laning, (laning) => {
      const parts = [
        `${laning.lane} lane, role ${laning.laneRole ?? 'unknown'}${laning.roaming ? ', roaming' : ''}`,
        marks(laning.marks, (mark) => laneMark(mark)),
        `opponents: ${laning.opponents.length === 0 ? 'none' : laning.opponents.map((o) => `${o.heroName} (${o.playerSlot})`).join(', ')}`,
        `comparison: ${block(laning.comparison, (c) => {
          const pair = block(
            c.pair,
            (p) =>
              `versus ${p.opponent.heroName}: ${marks(p.differences, (mark) => laneMark(mark, true))}`,
          );
          const totals = block(
            c.totalsAt10,
            (t) =>
              `lane at 10:00 gold ${number(t.ownGold)} against ${number(t.enemyGold)} (${signed(t.goldDifference)}), xp ${number(t.ownXp)} against ${number(t.enemyXp)} (${signed(t.xpDifference)})`,
          );
          return `net worth rank ${c.rank} of ${c.ownPlayers} in a ${c.ownPlayers} against ${c.enemyPlayers} lane; ${pair}; ${totals}`;
        })}`,
      ];
      return parts.join('\n      ');
    })}`,
  );
  lines.push(
    `    gold and xp: ${block(metrics.goldXp, (list) => marks(list, (v) => `gold ${number(v.gold)}, xp ${number(v.xp)}`))}`,
  );
  lines.push(
    `    major items: ${block(metrics.itemTimings, (timings) => {
      const items =
        timings.items.length === 0
          ? 'none'
          : timings.items.map((i) => `${i.name} (${number(i.cost)}) ${clock(i.time)}`).join(', ');
      const unknown =
        timings.notInConstants.length === 0
          ? ''
          : `; not in the constants: ${timings.notInConstants.join(', ')}`;
      return `${items}${unknown}`;
    })}`,
  );
  lines.push(
    `    deaths: ${block(metrics.deaths, (deaths) => {
      const mismatch =
        deaths.mismatch === null
          ? ''
          : `; MISMATCH: ${deaths.found} times found, deaths total ${deaths.total}`;
      return `${deaths.found} times from ${deaths.source} (deaths total ${deaths.total}): ${deaths.times.map(clock).join(', ') || 'none'}; in the first 10 minutes ${deaths.inFirstTenMinutes}; per 10 minutes ${deaths.perTenMinutes.map((band) => band.count).join(', ')}${mismatch}`;
    })}`,
  );
  lines.push(
    `    benchmarks: ${block(metrics.benchmarks, (benchmarks) =>
      Object.entries(benchmarks)
        .map(
          ([name, value]) =>
            `${name} ${value.raw === null ? '?' : Number(value.raw.toFixed(2))} (${value.pct === null ? '?' : `${Math.round(value.pct * 100)}%`})`,
        )
        .join(', '),
    )}`,
  );
  return lines;
}

function tower(loss: TowerLoss): string {
  const name = [loss.tier === null ? null : `tier ${loss.tier}`, loss.lane]
    .filter((part) => part !== null)
    .join(' ');
  return name === '' ? clock(loss.time) : `${clock(loss.time)} ${name}`;
}

function firstBloodPlayers(firstBlood: FirstBlood): string {
  const { killer, victim } = firstBlood;
  if (killer === null && victim === null) return '';
  return `, ${killer?.heroName ?? 'unknown'} killed ${victim?.heroName ?? 'unknown'}`;
}

export function formatMatchMetrics(metrics: MatchMetrics): string {
  const lines = [
    `Match ${metrics.matchId}`,
    `${metrics.gameMode.name}, ${clock(metrics.durationSeconds)}, ${metrics.radiantWin ? 'Radiant' : 'Dire'} won, ${metrics.parsed ? 'parsed' : 'not parsed'}, ${metrics.playerCount} players`,
    `Metrics version ${metrics.metricsVersion}; names and costs from patch ${metrics.constantsPatch ?? 'none'} constants`,
    'Times are game time as m:ss; 0:00 is the horn and negative times come before it.',
    `Scope: ${block(metrics.scope, () => 'every block')}`,
    '',
  ];
  lines.push(
    ...(metrics.netWorthLead.applies
      ? lead('Net worth lead', metrics.netWorthLead.value)
      : [`Net worth lead: ${block(metrics.netWorthLead, () => '')}`]),
  );
  lines.push(
    ...(metrics.xpLead.applies
      ? lead('XP lead', metrics.xpLead.value)
      : [`XP lead: ${block(metrics.xpLead, () => '')}`]),
  );
  lines.push(
    `Teamfights: ${block(metrics.teamfights, (t) =>
      [
        String(t.count),
        ...t.fights.map(
          (f) =>
            `  ${clock(f.start)} to ${clock(f.end)}: deaths ${sides(f.deaths)}; gold ${sides(f.gold, true)}; xp ${sides(f.xp, true)}`,
        ),
      ].join('\n'),
    )}`,
  );
  lines.push(
    `Positions: ${block(metrics.positions, (p) =>
      p.pairs
        .map(
          (pair) =>
            `\n  ${pair.position}: ${pair.radiant.heroName} (${pair.radiant.basis}) against ${pair.dire.heroName} (${pair.dire.basis}); net worth ${signed(pair.netWorthDifference)}, xp ${signed(pair.xpDifference)}, K/D/A ${pair.radiant.kills}/${pair.radiant.deaths}/${pair.radiant.assists} against ${pair.dire.kills}/${pair.dire.deaths}/${pair.dire.assists}`,
        )
        .join(''),
    )}`,
  );
  lines.push(
    `Radar: ${block(metrics.radar, (r) =>
      [
        `axes ${r.axes.join(', ')}; default slots ${r.defaults.radiant} and ${r.defaults.dire}`,
        ...r.players.map(
          (player) =>
            `  ${player.heroName}: ${r.axes.map((axis) => `${axis} ${player.values[axis]?.score ?? 0}`).join(', ')}`,
        ),
      ].join('\n'),
    )}`,
  );
  lines.push(
    `Objectives:${block(metrics.objectives, (o) =>
      [
        '',
        `  first blood: ${o.firstBlood === null ? 'none' : `${clock(o.firstBlood.time)}${firstBloodPlayers(o.firstBlood)} (first_blood_time field: ${o.firstBlood.firstBloodTimeField === null ? 'none' : clock(o.firstBlood.firstBloodTimeField)})`}`,
        `  towers lost by Radiant: ${o.towersLost.radiant.map(tower).join(', ') || 'none'}`,
        `  towers lost by Dire: ${o.towersLost.dire.map(tower).join(', ') || 'none'}`,
        `  Roshan killed by Radiant: ${o.roshanKills.radiant.map(clock).join(', ') || 'none'}`,
        `  Roshan killed by Dire: ${o.roshanKills.dire.map(clock).join(', ') || 'none'}`,
        `  left out: ${o.leftOut.join('; ')}`,
      ].join('\n'),
    ).replace(/^not applicable/, ' not applicable')}`,
  );
  for (const side of ['radiant', 'dire'] as const) {
    lines.push('', side === 'radiant' ? 'Radiant' : 'Dire');
    for (const p of metrics.players.filter((candidate) => candidate.side === side)) {
      lines.push(...player(p));
    }
  }
  return lines.join('\n');
}
