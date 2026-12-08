import type {
  MatchMetrics,
  MatchState,
  MatchView,
  PatchChanges,
  PatchList,
  PatchPage,
  QuestionReply,
  ReviewResponse,
} from '@backtrack/shared';
import answerItems from './answer-8855104859-2-items.json';
import review8855 from './review-8855104859.json';
import review8855wk from './review-8855104859-2.json';
import review9124 from './review-9124853730.json';
import review9125 from './review-9125266122.json';
import changes5174 from './changes-5174682823.json';
import changes8855 from './changes-8855104859.json';
import patch723 from './patch-7.23.json';
import patch741d from './patch-7.41d.json';
import patches from './patches.json';
import full from './state-8855104859.json';
import roaming from './state-9124853730.json';
import unparsed from './state-9125266122.json';
import basic from './state-9125267501.json';

// Real API answers, saved from the local API on 2026-12-08. They hold no player names or account
// ids. Some are cut short with jq to keep them small, as noted.
export type FullState = MatchState & { match: MatchView; metrics: MatchMetrics };

// 8855104859: ranked all pick on 7.41d, parsed, every block. Two players' death counts differ.
export const FULL = full as unknown as FullState;
// 9124853730: captains mode, parsed, three roaming players and an unpaired middle player.
export const ROAMING = roaming as unknown as FullState;
// 9125266122: turbo, never parsed.
export const UNPARSED = unparsed as unknown as FullState;
// 9125267501: an event game with 4 players, all on Radiant.
export const BASIC = basic as unknown as FullState;

// The patch notes in force for 8855104859: 7.41 to 7.41d, about its ten heroes and their items.
export const CHANGES = changes8855 as unknown as PatchChanges;
// 5174682823 is on 7.23e; its base 7.23 has no notes. Two notes kept per patch.
export const CHANGES_723 = changes5174 as unknown as PatchChanges;
// Patch 7.41d with up to 12 notes of each entity type kept.
export const PATCH_741D = patch741d as unknown as PatchPage;
// Patch 7.23: Valve published it as a separate page.
export const PATCH_723 = patch723 as unknown as PatchPage;
// The 14 newest patches.
export const PATCHES = patches as unknown as PatchList;

// Reviews from the sample generator: 8855104859 without a player and with Wraith King (slot 2),
// 9124853730 without a player, and the unparsed turbo match.
export const REVIEW = review8855 as unknown as ReviewResponse;
export const REVIEW_WK = review8855wk as unknown as ReviewResponse;
export const REVIEW_ROAMING = review9124 as unknown as ReviewResponse;
export const REVIEW_UNPARSED = review9125 as unknown as ReviewResponse;
// Wraith King's answer to "When did I buy my items?".
export const ANSWER_ITEMS = answerItems as unknown as QuestionReply;
