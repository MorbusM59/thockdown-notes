// VECTOR ONE: the builds. An adjective and a set of stat weights.
//
// The roster has two layers: the 15 pair-only archetype builds, each with a
// 1:1 split and a permanent unlock, and the 60 ordinary 2:2:1 builds that are
// available from the start. The list is deliberately grouped so the pair and
// its four variants read as one cluster.
//
// The weight formula is:
//   * pair archetypes use 1:1 for their two stats
//   * ordinary builds use 2:2:1 across three stats
//   * no stat outside that set is weighted at all

import type { Build } from '../model/vectors'

const ARCHETYPE_BUILDS = [
  { id: 'might-agility', name: 'Balanced', icon: 'tq-icon tq-builds-might-agility', weights: { might: 1, agility: 1 }, requiresUnlock: 'might-agility' },
  { id: 'might-perception', name: 'Measured', icon: 'tq-icon tq-builds-might-perception', weights: { might: 1, perception: 1 }, requiresUnlock: 'might-perception' },
  { id: 'might-intellect', name: 'Steadfast', icon: 'tq-icon tq-builds-might-intellect', weights: { might: 1, intellect: 1 }, requiresUnlock: 'might-intellect' },
  { id: 'might-charisma', name: 'Commanding', icon: 'tq-icon tq-builds-might-charisma', weights: { might: 1, charisma: 1 }, requiresUnlock: 'might-charisma' },
  { id: 'might-luck', name: 'Destined', icon: 'tq-icon tq-builds-might-luck', weights: { might: 1, luck: 1 }, requiresUnlock: 'might-luck' },
  { id: 'agility-perception', name: 'Nimble', icon: 'tq-icon tq-builds-agility-perception', weights: { agility: 1, perception: 1 }, requiresUnlock: 'agility-perception' },
  { id: 'agility-intellect', name: 'Spry', icon: 'tq-icon tq-builds-agility-intellect', weights: { agility: 1, intellect: 1 }, requiresUnlock: 'agility-intellect' },
  { id: 'agility-charisma', name: 'Vivacious', icon: 'tq-icon tq-builds-agility-charisma', weights: { agility: 1, charisma: 1 }, requiresUnlock: 'agility-charisma' },
  { id: 'agility-luck', name: 'Cunning', icon: 'tq-icon tq-builds-agility-luck', weights: { agility: 1, luck: 1 }, requiresUnlock: 'agility-luck' },
  { id: 'perception-intellect', name: 'Observant', icon: 'tq-icon tq-builds-perception-intellect', weights: { perception: 1, intellect: 1 }, requiresUnlock: 'perception-intellect' },
  { id: 'perception-charisma', name: 'Dignified', icon: 'tq-icon tq-builds-perception-charisma', weights: { perception: 1, charisma: 1 }, requiresUnlock: 'perception-charisma' },
  { id: 'perception-luck', name: 'Learned', icon: 'tq-icon tq-builds-perception-luck', weights: { perception: 1, luck: 1 }, requiresUnlock: 'perception-luck' },
  { id: 'intellect-charisma', name: 'Mirthful', icon: 'tq-icon tq-builds-intellect-charisma', weights: { intellect: 1, charisma: 1 }, requiresUnlock: 'intellect-charisma' },
  { id: 'intellect-luck', name: 'Incandescent', icon: 'tq-icon tq-builds-intellect-luck', weights: { intellect: 1, luck: 1 }, requiresUnlock: 'intellect-luck' },
  { id: 'charisma-luck', name: 'Glorious', icon: 'tq-icon tq-builds-charisma-luck', weights: { charisma: 1, luck: 1 }, requiresUnlock: 'charisma-luck' },
] satisfies ReadonlyArray<Build>

export const BUILDS: readonly Build[] = [
  ...ARCHETYPE_BUILDS,
  // --- Might + Agility
  { id: 'might-agility-perception', name: 'Brutal', icon: 'tq-icon tq-builds-might-agility-perception', weights: { might: 2, agility: 2, perception: 1 } },
  { id: 'might-agility-intellect', name: 'Ferocious', icon: 'tq-icon tq-builds-might-agility-intellect', weights: { might: 2, agility: 2, intellect: 1 } },
  { id: 'might-agility-charisma', name: 'Dashing', icon: 'tq-icon tq-builds-might-agility-charisma', weights: { might: 2, agility: 2, charisma: 1 } },
  { id: 'might-agility-luck', name: 'Fortunate', icon: 'tq-icon tq-builds-might-agility-luck', weights: { might: 2, agility: 2, luck: 1 } },

  // --- Might + Perception
  { id: 'might-perception-agility', name: 'Grim', icon: 'tq-icon tq-builds-might-perception-agility', weights: { might: 2, perception: 2, agility: 1 } },
  { id: 'might-perception-intellect', name: 'Vigilant', icon: 'tq-icon tq-builds-might-perception-intellect', weights: { might: 2, perception: 2, intellect: 1 } },
  { id: 'might-perception-charisma', name: 'Imposing', icon: 'tq-icon tq-builds-might-perception-charisma', weights: { might: 2, perception: 2, charisma: 1 } },
  { id: 'might-perception-luck', name: 'Propitious', icon: 'tq-icon tq-builds-might-perception-luck', weights: { might: 2, perception: 2, luck: 1 } },

  // --- Might + Intellect
  { id: 'might-intellect-agility', name: 'Stoic', icon: 'tq-icon tq-builds-might-intellect-agility', weights: { might: 2, intellect: 2, agility: 1 } },
  { id: 'might-intellect-perception', name: 'Sagacious', icon: 'tq-icon tq-builds-might-intellect-perception', weights: { might: 2, intellect: 2, perception: 1 } },
  { id: 'might-intellect-charisma', name: 'Imperial', icon: 'tq-icon tq-builds-might-intellect-charisma', weights: { might: 2, intellect: 2, charisma: 1 } },
  { id: 'might-intellect-luck', name: 'Blessed', icon: 'tq-icon tq-builds-might-intellect-luck', weights: { might: 2, intellect: 2, luck: 1 } },

  // --- Might + Charisma
  { id: 'might-charisma-agility', name: 'Valiant', icon: 'tq-icon tq-builds-might-charisma-agility', weights: { might: 2, charisma: 2, agility: 1 } },
  { id: 'might-charisma-perception', name: 'Persuasive', icon: 'tq-icon tq-builds-might-charisma-perception', weights: { might: 2, charisma: 2, perception: 1 } },
  { id: 'might-charisma-intellect', name: 'Noble', icon: 'tq-icon tq-builds-might-charisma-intellect', weights: { might: 2, charisma: 2, intellect: 1 } },
  { id: 'might-charisma-luck', name: 'Fortuitous', icon: 'tq-icon tq-builds-might-charisma-luck', weights: { might: 2, charisma: 2, luck: 1 } },

  // --- Might + Luck
  { id: 'might-luck-agility', name: 'Rugged', icon: 'tq-icon tq-builds-might-luck-agility', weights: { might: 2, luck: 2, agility: 1 } },
  { id: 'might-luck-perception', name: 'Canny', icon: 'tq-icon tq-builds-might-luck-perception', weights: { might: 2, luck: 2, perception: 1 } },
  { id: 'might-luck-intellect', name: 'Regal', icon: 'tq-icon tq-builds-might-luck-intellect', weights: { might: 2, luck: 2, intellect: 1 } },
  { id: 'might-luck-charisma', name: 'Lucky', icon: 'tq-icon tq-builds-might-luck-charisma', weights: { might: 2, luck: 2, charisma: 1 } },

  // --- Agility + Perception
  { id: 'agility-perception-might', name: 'Lithe', icon: 'tq-icon tq-builds-agility-perception-might', weights: { agility: 2, perception: 2, might: 1 } },
  { id: 'agility-perception-intellect', name: 'Keen', icon: 'tq-icon tq-builds-agility-perception-intellect', weights: { agility: 2, perception: 2, intellect: 1 } },
  { id: 'agility-perception-charisma', name: 'Poised', icon: 'tq-icon tq-builds-agility-perception-charisma', weights: { agility: 2, perception: 2, charisma: 1 } },
  { id: 'agility-perception-luck', name: 'Favored', icon: 'tq-icon tq-builds-agility-perception-luck', weights: { agility: 2, perception: 2, luck: 1 } },

  // --- Agility + Intellect
  { id: 'agility-intellect-might', name: 'Swift', icon: 'tq-icon tq-builds-agility-intellect-might', weights: { agility: 2, intellect: 2, might: 1 } },
  { id: 'agility-intellect-perception', name: 'Precise', icon: 'tq-icon tq-builds-agility-intellect-perception', weights: { agility: 2, intellect: 2, perception: 1 } },
  { id: 'agility-intellect-charisma', name: 'Graceful', icon: 'tq-icon tq-builds-agility-intellect-charisma', weights: { agility: 2, intellect: 2, charisma: 1 } },
  { id: 'agility-intellect-luck', name: 'Serendipitous', icon: 'tq-icon tq-builds-agility-intellect-luck', weights: { agility: 2, intellect: 2, luck: 1 } },

  // --- Agility + Charisma
  { id: 'agility-charisma-might', name: 'Wily', icon: 'tq-icon tq-builds-agility-charisma-might', weights: { agility: 2, charisma: 2, might: 1 } },
  { id: 'agility-charisma-perception', name: 'Dapper', icon: 'tq-icon tq-builds-agility-charisma-perception', weights: { agility: 2, charisma: 2, perception: 1 } },
  { id: 'agility-charisma-intellect', name: 'Elegant', icon: 'tq-icon tq-builds-agility-charisma-intellect', weights: { agility: 2, charisma: 2, intellect: 1 } },
  { id: 'agility-charisma-luck', name: 'Bountiful', icon: 'tq-icon tq-builds-agility-charisma-luck', weights: { agility: 2, charisma: 2, luck: 1 } },

  // --- Agility + Luck
  { id: 'agility-luck-might', name: 'Elusive', icon: 'tq-icon tq-builds-agility-luck-might', weights: { agility: 2, luck: 2, might: 1 } },
  { id: 'agility-luck-perception', name: 'Furtive', icon: 'tq-icon tq-builds-agility-luck-perception', weights: { agility: 2, luck: 2, perception: 1 } },
  { id: 'agility-luck-intellect', name: 'Lustrous', icon: 'tq-icon tq-builds-agility-luck-intellect', weights: { agility: 2, luck: 2, intellect: 1 } },
  { id: 'agility-luck-charisma', name: 'Fateful', icon: 'tq-icon tq-builds-agility-luck-charisma', weights: { agility: 2, luck: 2, charisma: 1 } },

  // --- Perception + Intellect
  { id: 'perception-intellect-might', name: 'Astute', icon: 'tq-icon tq-builds-perception-intellect-might', weights: { perception: 2, intellect: 2, might: 1 } },
  { id: 'perception-intellect-agility', name: 'Calculated', icon: 'tq-icon tq-builds-perception-intellect-agility', weights: { perception: 2, intellect: 2, agility: 1 } },
  { id: 'perception-intellect-charisma', name: 'Refined', icon: 'tq-icon tq-builds-perception-intellect-charisma', weights: { perception: 2, intellect: 2, charisma: 1 } },
  { id: 'perception-intellect-luck', name: 'Sage', icon: 'tq-icon tq-builds-perception-intellect-luck', weights: { perception: 2, intellect: 2, luck: 1 } },

  // --- Perception + Charisma
  { id: 'perception-charisma-might', name: 'Composed', icon: 'tq-icon tq-builds-perception-charisma-might', weights: { perception: 2, charisma: 2, might: 1 } },
  { id: 'perception-charisma-agility', name: 'Courteous', icon: 'tq-icon tq-builds-perception-charisma-agility', weights: { perception: 2, charisma: 2, agility: 1 } },
  { id: 'perception-charisma-intellect', name: 'Majestic', icon: 'tq-icon tq-builds-perception-charisma-intellect', weights: { perception: 2, charisma: 2, intellect: 1 } },
  { id: 'perception-charisma-luck', name: 'Auspicious', icon: 'tq-icon tq-builds-perception-charisma-luck', weights: { perception: 2, charisma: 2, luck: 1 } },

  // --- Perception + Luck
  { id: 'perception-luck-might', name: 'Watchful', icon: 'tq-icon tq-builds-perception-luck-might', weights: { perception: 2, luck: 2, might: 1 } },
  { id: 'perception-luck-agility', name: 'Wary', icon: 'tq-icon tq-builds-perception-luck-agility', weights: { perception: 2, luck: 2, agility: 1 } },
  { id: 'perception-luck-intellect', name: 'Immaculate', icon: 'tq-icon tq-builds-perception-luck-intellect', weights: { perception: 2, luck: 2, intellect: 1 } },
  { id: 'perception-luck-charisma', name: 'Opportune', icon: 'tq-icon tq-builds-perception-luck-charisma', weights: { perception: 2, luck: 2, charisma: 1 } },

  // --- Intellect + Charisma
  { id: 'intellect-charisma-might', name: 'Scholarly', icon: 'tq-icon tq-builds-intellect-charisma-might', weights: { intellect: 2, charisma: 2, might: 1 } },
  { id: 'intellect-charisma-agility', name: 'Polished', icon: 'tq-icon tq-builds-intellect-charisma-agility', weights: { intellect: 2, charisma: 2, agility: 1 } },
  { id: 'intellect-charisma-perception', name: 'Erudite', icon: 'tq-icon tq-builds-intellect-charisma-perception', weights: { intellect: 2, charisma: 2, perception: 1 } },
  { id: 'intellect-charisma-luck', name: 'Provident', icon: 'tq-icon tq-builds-intellect-charisma-luck', weights: { intellect: 2, charisma: 2, luck: 1 } },

  // --- Intellect + Luck
  { id: 'intellect-luck-might', name: 'Arcane', icon: 'tq-icon tq-builds-intellect-luck-might', weights: { intellect: 2, luck: 2, might: 1 } },
  { id: 'intellect-luck-agility', name: 'Omniscient', icon: 'tq-icon tq-builds-intellect-luck-agility', weights: { intellect: 2, luck: 2, agility: 1 } },
  { id: 'intellect-luck-perception', name: 'Sly', icon: 'tq-icon tq-builds-intellect-luck-perception', weights: { intellect: 2, luck: 2, perception: 1 } },
  { id: 'intellect-luck-charisma', name: 'Premonitory', icon: 'tq-icon tq-builds-intellect-luck-charisma', weights: { intellect: 2, luck: 2, charisma: 1 } },

  // --- Charisma + Luck
  { id: 'charisma-luck-might', name: 'Gilded', icon: 'tq-icon tq-builds-charisma-luck-might', weights: { charisma: 2, luck: 2, might: 1 } },
  { id: 'charisma-luck-agility', name: 'Radiant', icon: 'tq-icon tq-builds-charisma-luck-agility', weights: { charisma: 2, luck: 2, agility: 1 } },
  { id: 'charisma-luck-perception', name: 'Golden', icon: 'tq-icon tq-builds-charisma-luck-perception', weights: { charisma: 2, luck: 2, perception: 1 } },
  { id: 'charisma-luck-intellect', name: 'Splendid', icon: 'tq-icon tq-builds-charisma-luck-intellect', weights: { charisma: 2, luck: 2, intellect: 1 } },
] satisfies ReadonlyArray<Build>
