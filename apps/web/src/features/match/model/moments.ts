import type { MatchMetrics } from '@backtrack/shared';
import { minute, number, percent } from '../format.ts';
import { sideName } from './teams.ts';

// The one fact about the lead the chart does not show by itself: that the winner came back from a
// deficit larger than the share the metrics count (WinnerDeficit), when and by how much. Null when
// the winner was never that far behind, or without the lead.
export function comebackText(metrics: MatchMetrics): string | null {
  if (!metrics.netWorthLead.applies) return null;
  const { winner } = metrics.netWorthLead.value;
  if (!winner.behindByMoreThanThreshold || winner.worstShare === null) return null;
  const worst = winner.worstShare;
  return `${sideName(winner.side)} won after being ${number(worst.value)} net worth behind at ${minute(worst.minute)}, ${percent(worst.share)} of both teams' gold.`;
}
