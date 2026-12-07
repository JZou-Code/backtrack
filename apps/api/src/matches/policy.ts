import type { ParsePolicy } from '../config/index.ts';

// Seconds to wait before the next parse check. Check 0 follows the parse request.
export function parseCheckDelaySeconds(check: number, policy: ParsePolicy): number {
  return Math.min(policy.baseDelaySeconds * 2 ** check, policy.maxDelaySeconds);
}
