// What the CHROME around the editor shows, assembled by the director's side
// of the house rather than by the hook: these are game numbers, and React has
// no opinion about them.
//
import type { StageContext } from './core/stage'
import { desktopCombatLog } from './stages/combatLog'
import { TACTIC_KEYS, TACTIC_LABELS, TACTIC_EXPLANATIONS, poisonDamage, type SideTally, type Tactics } from './model/tactics'
import { monsterReadouts } from './stages/encounter'
import { combatVitals } from './stages/combat'
import { roundFromJson } from './model/combat'
import { COMBAT_STAGE_ID } from './stages/ids'
import type { EscapeMenuChromeGauge, EscapeMenuChromePill, EscapeMenuModeChrome, EscapeMenuReadout } from '@thockdown/interaction/escapeMenu/escapeMenuContract'
import { moteBalance, statPointProgress, statPointsAvailable, statPointStanding } from './model/motes'
import { famePointProgress, famePointsAvailable, famePointStanding, goldBalance } from './model/gold'
import { displayEncounter } from './stages/levelProgress'
import { activeGame, armorOf, heldModifiers, keptModifierIds, playerTierOf, profileOf, type GameRecord, type GameSave } from './model/gameState'
import { itemArmor } from './model/armor'
import type { Content } from './content'
import { buildWeightInitials } from './model/vectors'
import { describeModifier, descriptionStyleOf, type DescriptionStyle, type Modifier, type ModifierKind } from './model/modifiers'
import { moveLine } from './model/moves'
import { damageFrom, speciesModifier } from './model/monsters'
import { STAT_ICONS, STAT_KEYS, STAT_LABELS } from './model/stats'

/**
 * The icon per non-stat readout. The six stats bring their own
 * (model/stats.ts's STAT_ICONS, from the same design document's status line);
 * these are the quantities on either side of them.
 *
 * One is FIXED BY THE RAIL rather than chosen here: fame is the crown on the
 * gauge below (chromeGauges), and the same quantity carrying two different
 * glyphs in two places on the same chrome would read as two different
 * quantities. It appears here only where there is no run at all, as the
 * profile's best.
 *
 * A stat point waiting used to have a readout too, in the star. It does not
 * now: the rail's own star gauge says how many are waiting, under the bar
 * that fills toward the next -- and the same number in two places on one
 * chrome is the thing the paragraph above is about.
 */
const READOUT_ICONS = {
  hp: 'tq-icon tq-derived-health',
  armor: 'tq-icon tq-combat-armor',
  fame: 'tq-icon tq-journey-fame',
  games: 'tq-icon tq-journey-games-started',
  tier: 'tq-icon tq-journey-tier',
} as const

/**
 * The two currencies, on the STATS ROW rather than up with the stats.
 *
 * They buy what the strip between them holds -- gold buys items, motes buy
 * traits -- so they belong beside it: a balance read on the tab bar and the
 * things it was spent on read a whole editor away were two halves of one
 * thought in two places. Gold leads (items read out from the left), motes
 * trail (traits read in from the right), each mirroring its own half.
 *
 * The book, not a second gem: this is what motes are SPENT ON, and the icon
 * beside a balance names what the balance is for.
 */
const METER_ICONS = {
  gold: 'tq-icon tq-journey-gold',
  motes: 'tq-icon tq-journey-motes',
} as const

export function statusReadouts(save: GameSave, content: Content): EscapeMenuReadout[] {
  const game = activeGame(save)
  if (!game) {
    return [
      { key: 'games', icon: READOUT_ICONS.games, label: 'Games started', value: String(save.profile.gamesStarted) },
      { key: 'best', icon: READOUT_ICONS.fame, label: 'Best fame', value: String(save.profile.bestFame) },
    ]
  }

  const profile = profileOf(save, game, content)
  const armor = armorOf(save, game, content)

  return [
    { key: 'hp', icon: READOUT_ICONS.hp, label: 'Health', value: `${game.hitPoints}/${profile.derived.maxHitPoints}` },
    {
      key: 'armor',
      icon: READOUT_ICONS.armor,
      // BOTH POOLS, never their sum. Armor is two numbers that behave
      // differently -- item armor is spent as it absorbs and is now spent
      // PER ITEM, natural armor cannot be worn away (model/armor.ts) -- so a
      // player reading `11` cannot tell what a fight is about to cost them.
      // The parenthesis is the part that survives it.
      //
      // The items' pools are summed into one figure rather than listed: which
      // piece is wearing is the strip's business (each item's own pill), and a
      // status line that grew a number per carried item would be four
      // quantities where the reader wanted one.
      //
      // Shown at zero rather than hidden, unlike its own first version:
      // armor is a standing property of the character the way hit points
      // are, and a readout that appears only once it is non-zero teaches
      // that armor is a thing that happens to you rather than a thing you
      // have. The row is a status line, not a list of what is currently
      // interesting.
      label: 'Armor (natural)',
      value: `${itemArmor(armor)}(${Math.max(0, armor.natural)})`,
    },
    // HOW FAR YOU HAVE COME, and nothing else. The tier is a quantity and
    // the only one fame buys (Ascendant), so it is a figure like every other
    // pill on this row.
    //
    // It used to carry the three content vectors in its tooltip, which put
    // two different kinds of fact behind one glyph: a BUILD is how a
    // character grows -- a set of proportions, fixed from creation -- and a
    // TIER is how far they have got along it. Reading "Tier -- Hulking
    // Mertok Duelist" made the tier look like a property of the build. They
    // are separate now, and the vectors have nameplates of their own below.
    {
      key: 'tier',
      icon: READOUT_ICONS.tier,
      // The NOUN alone. Every readout on this row composes its own tooltip
      // and accessible name as "<label>: <value>" (EscapeMenuStatus.tsx), so
      // a label that already carried the figure read as "Tier: 5: 5".
      label: 'Tier',
      value: String(playerTierOf(game)),
    },
    // WHAT YOU ARE: three nameplates, one per content vector, each an icon
    // and a tooltip and no figure at all (escapeMenuContract.ts). A name is
    // not a quantity, and three word-pills among eight glyph-and-figure ones
    // would read as a different bar -- but the glyph is how a player
    // recognises what they chose, and before this there was no way to see
    // any of the three again after creation.
    //
    // A vector the run has not answered is simply absent, because character
    // creation asks one screen at a time and a half-built character is a
    // real state rather than a broken one.
    ...vectorNameplates(game, content, descriptionStyleOf(save.settings)),
    // Effective stats, not base: what a check actually rolls against is
    // what the player needs to see. The base cap is a rule about
    // progression, not about what is true of them right now.
    ...STAT_KEYS.map((key) => ({
      key,
      icon: STAT_ICONS[key],
      label: STAT_LABELS[key],
      value: String(profile.stats[key]),
    })),
  ]
}

/**
 * The build, the species and the class, as icon-only pills.
 *
 * A NAME IS NOT ALL THERE IS TO SAY, and for two of the three it was: the
 * species and the class named themselves and stopped, so the one place in a
 * run where a player can look up what they chose told them nothing they did
 * not already know from having chosen it. Each carries what it DOES now --
 * the species its effects, the class a line per move -- in the run's own
 * description style, exactly as the item and trait pills do (`pillsOf`), so
 * one setting governs every description the game writes.
 *
 * The BUILD's tooltip carries its weights as repeated initials -- "Brutish
 * (MMMA)" -- because the weights are the whole of what a build is and there
 * is no other place in a run to read them. It has no effects to list: a build
 * is a ratio, and the initials ARE its description.
 *
 * Each vector's own icon, so the pill is recognisable as the thing that was
 * picked at creation rather than as a generic marker.
 */
function vectorNameplates(game: GameRecord, content: Content, describe: DescriptionStyle): EscapeMenuReadout[] {
  const build = content.builds.find((candidate) => candidate.id === game.buildId)
  const species = content.species.find((candidate) => candidate.id === game.speciesId)
  const combatClass = content.combatClasses.find((candidate) => candidate.id === game.classId)
  const plates: EscapeMenuReadout[] = []
  if (build) plates.push({ key: 'build', icon: build.icon, label: `${build.name} (${buildWeightInitials(build)})` })
  if (species) {
    const asModifier = speciesModifier(species)
    plates.push({
      key: 'species',
      icon: species.icon,
      label: species.name,
      detail: asModifier ? describeModifier(asModifier, describe) : [],
    })
  }
  if (combatClass) {
    plates.push({
      key: 'class',
      icon: combatClass.icon,
      label: combatClass.name,
      // ONE LINE PER MOVE, named, because a class IS its moves and a bare
      // list of effects would not say which of them arrive together. The
      // whole of each move, in the same form a monster offer's tooltip uses
      // for its own (stages/encounter.ts's `monsterDetail`).
      detail: combatClass.moves.map((move) => `${move.name}: ${moveLine(move, describe)}`),
    })
  }
  return plates
}

const ROMAN: readonly (readonly [number, string])[] = [
  [1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'],
  [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I'],
]

/**
 * The level, in roman numerals, because the counter is read as a heading for
 * the run rather than as a quantity -- and because it has to sit beside two
 * arabic numbers (the round and the actions left) without being mistaken for
 * one of them.
 */
export function romanNumeral(value: number): string {
  let remaining = Math.max(0, Math.floor(value))
  if (remaining === 0) return '—'
  let out = ''
  for (const [amount, symbol] of ROMAN) {
    while (remaining >= amount) {
      out += symbol
      remaining -= amount
    }
  }
  return out
}

/**
 * The one line in the note-id position: `V-3 [Combat]` -- where in the run
 * you are, and what you are looking at. It answers the same question a
 * note's `$id` box does, which is why it sits there: WHICH one is this, at a
 * glance, in a box that does not move as the answer changes.
 *
 * LEVEL-ENCOUNTER, on one hyphen, because they are one position: a level is
 * ten encounters and neither half locates you without the other. The level
 * stays roman and the encounter is arabic, which is what keeps a two-part
 * address from reading as a range -- and the roman half is a heading for the
 * run rather than a quantity, exactly as `romanNumeral` says.
 *
 * The encounter is the one the player is ON, which after a spoils screen is
 * the one they are preparing for rather than the one they just finished:
 * everything about that fight is behind them (stages/levelProgress.ts).
 */
export function chromeIdentity(save: GameSave, stageTitle: string): string {
  const game = activeGame(save)
  const where = game ? `${romanNumeral(game.level)}-${displayEncounter(game)} ` : ''
  return `${where}[${stageTitle}]`
}

/**
 * The two currencies, flanking the strip. See METER_ICONS for why they are
 * here rather than on the tab bar with the stats.
 *
 * Both are BALANCES -- what is left to spend -- not totals earned. Motes have
 * two numbers and this is deliberately the smaller one: how close the next
 * stat point is reads the TOTAL instead, and that is the rail's job (see
 * model/motes.ts for why one running balance could not express both).
 */
export function chromeMeters(save: GameSave): EscapeMenuModeChrome['meters'] {
  const game = activeGame(save)
  if (!game) return undefined
  return {
    leading: {
      key: 'gold',
      icon: METER_ICONS.gold,
      label: 'Gold to spend',
      value: String(goldBalance(game.goldEarned, game.goldSpentOnItems)),
    },
    trailing: {
      key: 'motes',
      icon: METER_ICONS.motes,
      label: 'Motes to spend',
      value: String(moteBalance(game.experienceEarned, game.experienceSpentOnTraits)),
    },
  }
}

function pillsOf(
  held: readonly Modifier[],
  kind: Modifier['kind'],
  kept: readonly string[],
  onKeep: ((kind: ModifierKind, modifierId: string) => void) | undefined,
  describe: DescriptionStyle,
): EscapeMenuChromePill[] {
  return held
    .filter((modifier) => modifier.kind === kind)
    // Acquisition order. One pill per thing held, which is also one per thing
    // there IS: a run cannot hold two of anything (model/gameState.ts's
    // `acquireModifier`), so the id is the key.
    .map((modifier) => ({
      key: modifier.id,
      icon: modifier.icon,
      label: modifier.name,
      detail: [
        ...describeModifier(modifier, describe),
        // What the lit one MEANS, said on the pill rather than left to be
        // discovered at the end of the level. Exactly one per kind is lit at
        // all times (`keptModifierId` defaults to the newest find), so this
        // line is on exactly one pill per kind too.
        kept.includes(modifier.id)
          ? 'Kept when this level ends'
          : 'Press to keep this one when the level ends',
      ],
      isActive: kept.includes(modifier.id),
      onActivate: onKeep ? () => onKeep(kind, modifier.id) : undefined,
    }))
}

/**
 * What the run is carrying, across the width the snapshot timeline occupies:
 * items reading out from the left, traits in from the right.
 *
 * This is what replaced the two permanent ring cells and the two screens
 * behind them. It costs nothing per screen and is always true, where those
 * cost three of twelve cells everywhere to be true on demand.
 */
export function chromeStrip(
  save: GameSave,
  catalog: ReadonlyMap<string, Modifier>,
  onKeep?: (kind: ModifierKind, modifierId: string) => void,
): EscapeMenuModeChrome['strip'] {
  const game = activeGame(save)
  if (!game) return undefined
  const held = heldModifiers(save, game.id, catalog)
  const describe = descriptionStyleOf(save.settings)
  return {
    leading: pillsOf(held, 'item', keptModifierIds(save, game, 'item'), onKeep, describe),
    trailing: pillsOf(held, 'trait', keptModifierIds(save, game, 'trait'), onKeep, describe),
  }
}

/** One desktop history entry per choice. Mobile keeps the full round log. */
export function desktopNarration(save: GameSave): readonly string[] {
  const { stack, narration, returnLines = 0 } = save.director
  const frame = stack.at(-1)
  if (!frame) return narration
  const { state } = frame
  if (returnLines) return narration.slice(0, returnLines)
  if (frame.stageId !== COMBAT_STAGE_ID) return narration
  const count = typeof state.latestCount === 'number' ? state.latestCount : 1
  const round = roundFromJson(state.round).roundNumber
  return desktopCombatLog(narration.slice(0, count), romanNumeral(round))
}

type Fight = NonNullable<ReturnType<typeof combatVitals>>

function combatStrip(fight: Fight): EscapeMenuModeChrome['strip'] {
  const labels = { hit: 'Hit after dodge check', crit: 'Critical on hit', dodge: 'Dodge' }
  const side = (name: string, icon: string, odds: Fight['playerOdds']) => [
    { key: 'actor', icon, label: name },
    ...(['hit', 'crit', 'dodge'] as const).map(key => ({
      key, icon: `tq-icon tq-derived-${key}`, value: Math.round(odds[key] * 100) + '%',
      label: `${name} · ${labels[key]}`,
    })),
  ]
  const tactics = (owner: string, rules: Tactics, tally: SideTally) =>
    TACTIC_KEYS.filter(key => rules[key] > 0).map(key => {
      const rate = Math.round(rules[key] * 100) + '%'
      const value = key === 'poison' ? String(poisonDamage(tally))
        : key === 'combo' ? Math.round(rules.combo * tally.strikes * 100) + '%'
        : key === 'mark' ? String(Math.round(rules.mark * (tally.firstBlow ?? 0)))
        : key === 'setup' ? String(Math.round(rules.setup * tally.openingBlow))
        : rate
      return {
        key: `${owner}-${key}`, icon: `tq-icon tq-tactics-${key}`, value,
        label: `${owner} · ${TACTIC_LABELS[key]} (${rate})`, detail: [TACTIC_EXPLANATIONS[key]],
      }
    })
  return {
    label: 'Combat odds and tactics',
    leading: side('Player', 'tq-icon tq-actors-player', fight.playerOdds),
    center: [
      ...tactics('Player', fight.playerTactics, fight.tallies.player),
      ...tactics(fight.name, fight.monsterTactics, fight.tallies.monster),
    ],
    trailing: side(fight.name, fight.icon, fight.monsterOdds).reverse(),
  }
}

export function desktopChrome(context: StageContext, status: EscapeMenuModeChrome): EscapeMenuModeChrome {
  const frame = context.save.director.stack.at(-1)
  const enemy = frame?.stageId === COMBAT_STAGE_ID ? combatVitals(frame.state, context) : null
  const leading = status.readouts.filter(r => r.key === 'hp' || r.key === 'armor')
  const center = status.readouts.filter(r => r.value === undefined)
  const actions = (value: number): EscapeMenuReadout => ({
    key: 'actions', icon: 'tq-icon tq-derived-actions', label: 'Action points', value: String(value),
  })
  if (context.profile) {
    leading.push(actions(enemy?.playerActions ?? context.profile.derived.actionsPerRound))
    leading.push({
      key: 'damage', icon: 'tq-icon tq-derived-damage', label: 'Damage per ordinary blow before armor',
      value: String(Math.round(enemy?.playerDamage ?? damageFrom(context.profile.derived.damageMultiplier))),
    })
  }
  const trailing = enemy ? monsterReadouts(enemy) : []
  return {
    ...status,
    readouts: status.readouts.filter(r => !leading.includes(r) && !center.includes(r)),
    chapterReadouts: { leading, trailing },
    strip: enemy ? combatStrip(enemy) : status.strip && { ...status.strip, center },
    narration: desktopNarration(context.save),
  }
}

/**
 * The rail's gauges, top to bottom: FAME, then the next stat point.
 *
 * Each carries, under its icon, how many of that gauge's own points are
 * WAITING TO BE SPENT -- the bar is progress toward the next one, the tally
 * is what is already in hand. It was the count SPENT first, which is a true
 * number nobody acts on: what the reader wants from that column is whether
 * there is anything to do, and the bar directly above it is filling toward
 * exactly that. Both are derived from the ladder rather than stored, so
 * neither can disagree with the earnings behind it (model/milestones.ts).
 *
 * THE TWO ARE THE SAME LADDER, which is why they sit one above the other:
 * fame is what gold earns and stat points are what experience earns, on
 * identical numbers. Fame is on top because it is what the whole run is for;
 * the stat-point cycle below it is the one that grows the character that
 * earns the gold.
 *
 * Both read their stream's TOTAL against the moving threshold, so neither
 * moves when the currency is spent -- gold on an item, motes on a trait.
 * That is the whole of the two-fields-not-one design and the thing a single
 * running balance could not express.
 *
 * EACH ONE IS PRESSED to reach where its points are spent, and that is why
 * `onOpen` is passed in rather than the two screens being named here: this
 * file assembles numbers, and which stage a press opens is the hook's
 * business (see useAdventureEscapeMenu). A gauge leads there whether or not
 * anything is waiting -- a way in that appears only when it is useful is one
 * the player cannot go looking for, and both screens are worth reading
 * empty.
 */
export function chromeGauges(
  save: GameSave,
  onOpen?: (gauge: 'fame' | 'statPoint') => void,
): EscapeMenuChromeGauge[] {
  const game = activeGame(save)
  if (!game) return []

  const fame = famePointStanding(game.goldEarned, game.goldToNextFamePoint, game.famePointsSpent)
  const fameWaiting = famePointsAvailable(game.goldEarned, game.goldToNextFamePoint, game.famePointsSpent)
  const stat = statPointStanding(game.experienceEarned, game.experienceToNextStatPoint, game.statPointsSpent)
  const statWaiting = statPointsAvailable(game.experienceEarned, game.experienceToNextStatPoint, game.statPointsSpent)
  return [
    {
      key: 'fame',
      icon: 'tq-icon tq-journey-fame',
      ratio: famePointProgress(game.goldEarned, game.goldToNextFamePoint, game.famePointsSpent),
      count: fameWaiting,
      label: 'Next fame point',
      detail: [
        `${fame.into} of ${fame.span} gold earned toward it`,
        `${game.goldEarned} earned in total, next point at ${game.goldToNextFamePoint}`,
        `${fameWaiting} in hand, ${game.famePointsSpent} spent`,
      ],
      ...(onOpen ? { action: { label: 'Open your renown', onActivate: () => onOpen('fame') } } : {}),
    },
    {
      key: 'statPoint',
      icon: 'tq-icon tq-controls-stat-point',
      ratio: statPointProgress(game.experienceEarned, game.experienceToNextStatPoint, game.statPointsSpent),
      count: statWaiting,
      label: 'Next stat point',
      detail: [
        `${stat.into} of ${stat.span} motes earned toward it`,
        `${game.experienceEarned} earned in total, next point at ${game.experienceToNextStatPoint}`,
        `${statWaiting} waiting, ${game.statPointsSpent} spent`,
      ],
      ...(onOpen ? { action: { label: 'Spend a stat point', onActivate: () => onOpen('statPoint') } } : {}),
    },
  ]
}
