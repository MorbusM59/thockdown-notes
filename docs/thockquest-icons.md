# ThockQuest icon catalog

[Adventure platform](adventure-platform.md) · 469 monochrome SVGs. Each preview loads the actual game asset. The catalog includes vocabulary for conditional effects even where no current item grants them.

## Maintaining the set

- Replace a drawing in place in [icons](../packages/adventure/icons/). Keep the key stable for saved narration. Review the corresponding row here and update its meaning if needed. Avoid separate preview copies.
- For a new concept add a unique kebab-case key, SVG, matching mask in icons.css and row here. Use `tq-icon tq-<key>` in the game and keep a readable fallback in narration. Run the adventure icon contract test.
- Use the stat initials as a reference. Work on a 120 × 110 canvas in currentColor. Keep one bold silhouette, taper secondary strokes and leave open space between them. Check at 16 and 24 px before adding ornament.
- Distinguish the accuracy check (miss) from evasion (dodge). Initial and final marks put the boundary on opposite sides. Keep self and target conditions separate. A species identifies the opponent, while rank marks identify milestones.


## Actors

| Mark | Meaning | Key |
| --- | --- | --- |
| <img src="../packages/adventure/icons/actors-player.svg" width="48" alt=""> | Player | `actors-player` |
| <img src="../packages/adventure/icons/actors-monster.svg" width="48" alt=""> | Monster | `actors-monster` |
| <img src="../packages/adventure/icons/actors-mini-boss.svg" width="48" alt=""> | Mini boss | `actors-mini-boss` |
| <img src="../packages/adventure/icons/actors-boss.svg" width="48" alt=""> | Boss | `actors-boss` |

## Borders

| Mark | Meaning | Key |
| --- | --- | --- |
| <img src="../packages/adventure/icons/borders-stone-and-cold.svg" width="48" alt=""> | Stone and cold | `borders-stone-and-cold` |
| <img src="../packages/adventure/icons/borders-the-long-march.svg" width="48" alt=""> | The long march | `borders-the-long-march` |
| <img src="../packages/adventure/icons/borders-scavengers.svg" width="48" alt=""> | Scavengers | `borders-scavengers` |
| <img src="../packages/adventure/icons/borders-desperation.svg" width="48" alt=""> | Desperation | `borders-desperation` |
| <img src="../packages/adventure/icons/borders-fortune.svg" width="48" alt=""> | Fortune | `borders-fortune` |
| <img src="../packages/adventure/icons/borders-in-the-dark.svg" width="48" alt=""> | In the dark | `borders-in-the-dark` |

## Builds

Each build has a distinct emblem. The stable asset key identifies the stat mix for saved games. The weights beside each emblem describe the build independently of its artwork.

| Mark | Meaning | Key |
| --- | --- | --- |
| <img src="../packages/adventure/icons/builds-might-agility.svg" width="48" alt=""> | Balanced · balance scales (might ×1 · agility ×1) | `builds-might-agility` |
| <img src="../packages/adventure/icons/builds-might-perception.svg" width="48" alt=""> | Measured · measuring dividers (might ×1 · perception ×1) | `builds-might-perception` |
| <img src="../packages/adventure/icons/builds-might-intellect.svg" width="48" alt=""> | Steadfast · anchor (might ×1 · intellect ×1) | `builds-might-intellect` |
| <img src="../packages/adventure/icons/builds-might-charisma.svg" width="48" alt=""> | Commanding · pointing gauntlet (might ×1 · charisma ×1) | `builds-might-charisma` |
| <img src="../packages/adventure/icons/builds-might-luck.svg" width="48" alt=""> | Destined · star above mountain (might ×1 · luck ×1) | `builds-might-luck` |
| <img src="../packages/adventure/icons/builds-agility-perception.svg" width="48" alt=""> | Nimble · leaping hare (agility ×1 · perception ×1) | `builds-agility-perception` |
| <img src="../packages/adventure/icons/builds-agility-intellect.svg" width="48" alt=""> | Spry · grasshopper (agility ×1 · intellect ×1) | `builds-agility-intellect` |
| <img src="../packages/adventure/icons/builds-agility-charisma.svg" width="48" alt=""> | Vivacious · hummingbird (agility ×1 · charisma ×1) | `builds-agility-charisma` |
| <img src="../packages/adventure/icons/builds-agility-luck.svg" width="48" alt=""> | Cunning · fox head (agility ×1 · luck ×1) | `builds-agility-luck` |
| <img src="../packages/adventure/icons/builds-perception-intellect.svg" width="48" alt=""> | Observant · owl head (perception ×1 · intellect ×1) | `builds-perception-intellect` |
| <img src="../packages/adventure/icons/builds-perception-charisma.svg" width="48" alt=""> | Dignified · laurel wreath (perception ×1 · charisma ×1) | `builds-perception-charisma` |
| <img src="../packages/adventure/icons/builds-perception-luck.svg" width="48" alt=""> | Learned · open book (perception ×1 · luck ×1) | `builds-perception-luck` |
| <img src="../packages/adventure/icons/builds-intellect-charisma.svg" width="48" alt=""> | Mirthful · laughing mask (intellect ×1 · charisma ×1) | `builds-intellect-charisma` |
| <img src="../packages/adventure/icons/builds-intellect-luck.svg" width="48" alt=""> | Incandescent · flame (intellect ×1 · luck ×1) | `builds-intellect-luck` |
| <img src="../packages/adventure/icons/builds-charisma-luck.svg" width="48" alt=""> | Glorious · winged sun (charisma ×1 · luck ×1) | `builds-charisma-luck` |
| <img src="../packages/adventure/icons/builds-might-agility-perception.svg" width="48" alt=""> | Brutal · spiked mace (might ×2 · agility ×2 · perception ×1) | `builds-might-agility-perception` |
| <img src="../packages/adventure/icons/builds-might-agility-intellect.svg" width="48" alt=""> | Ferocious · roaring lion (might ×2 · agility ×2 · intellect ×1) | `builds-might-agility-intellect` |
| <img src="../packages/adventure/icons/builds-might-agility-charisma.svg" width="48" alt=""> | Dashing · plumed helmet (might ×2 · agility ×2 · charisma ×1) | `builds-might-agility-charisma` |
| <img src="../packages/adventure/icons/builds-might-agility-luck.svg" width="48" alt=""> | Fortunate · horseshoe (might ×2 · agility ×2 · luck ×1) | `builds-might-agility-luck` |
| <img src="../packages/adventure/icons/builds-might-perception-agility.svg" width="48" alt=""> | Grim · grim skull (might ×2 · perception ×2 · agility ×1) | `builds-might-perception-agility` |
| <img src="../packages/adventure/icons/builds-might-perception-intellect.svg" width="48" alt=""> | Vigilant · watchtower (might ×2 · perception ×2 · intellect ×1) | `builds-might-perception-intellect` |
| <img src="../packages/adventure/icons/builds-might-perception-charisma.svg" width="48" alt=""> | Imposing · fortress gate (might ×2 · perception ×2 · charisma ×1) | `builds-might-perception-charisma` |
| <img src="../packages/adventure/icons/builds-might-perception-luck.svg" width="48" alt=""> | Propitious · rising sun (might ×2 · perception ×2 · luck ×1) | `builds-might-perception-luck` |
| <img src="../packages/adventure/icons/builds-might-intellect-agility.svg" width="48" alt=""> | Stoic · carved stone face (might ×2 · intellect ×2 · agility ×1) | `builds-might-intellect-agility` |
| <img src="../packages/adventure/icons/builds-might-intellect-perception.svg" width="48" alt=""> | Sagacious · ancient oak (might ×2 · intellect ×2 · perception ×1) | `builds-might-intellect-perception` |
| <img src="../packages/adventure/icons/builds-might-intellect-charisma.svg" width="48" alt=""> | Imperial · imperial crown (might ×2 · intellect ×2 · charisma ×1) | `builds-might-intellect-charisma` |
| <img src="../packages/adventure/icons/builds-might-intellect-luck.svg" width="48" alt=""> | Blessed · halo with wings (might ×2 · intellect ×2 · luck ×1) | `builds-might-intellect-luck` |
| <img src="../packages/adventure/icons/builds-might-charisma-agility.svg" width="48" alt=""> | Valiant · sword upright in shield (might ×2 · charisma ×2 · agility ×1) | `builds-might-charisma-agility` |
| <img src="../packages/adventure/icons/builds-might-charisma-perception.svg" width="48" alt=""> | Persuasive · speaking lips with sound rays (might ×2 · charisma ×2 · perception ×1) | `builds-might-charisma-perception` |
| <img src="../packages/adventure/icons/builds-might-charisma-intellect.svg" width="48" alt=""> | Noble · fleur de lis (might ×2 · charisma ×2 · intellect ×1) | `builds-might-charisma-intellect` |
| <img src="../packages/adventure/icons/builds-might-charisma-luck.svg" width="48" alt=""> | Fortuitous · wishbone (might ×2 · charisma ×2 · luck ×1) | `builds-might-charisma-luck` |
| <img src="../packages/adventure/icons/builds-might-luck-agility.svg" width="48" alt=""> | Rugged · craggy peaks (might ×2 · luck ×2 · agility ×1) | `builds-might-luck-agility` |
| <img src="../packages/adventure/icons/builds-might-luck-perception.svg" width="48" alt=""> | Canny · raven head (might ×2 · luck ×2 · perception ×1) | `builds-might-luck-perception` |
| <img src="../packages/adventure/icons/builds-might-luck-intellect.svg" width="48" alt=""> | Regal · royal scepter (might ×2 · luck ×2 · intellect ×1) | `builds-might-luck-intellect` |
| <img src="../packages/adventure/icons/builds-might-luck-charisma.svg" width="48" alt=""> | Lucky · four leaf clover (might ×2 · luck ×2 · charisma ×1) | `builds-might-luck-charisma` |
| <img src="../packages/adventure/icons/builds-agility-perception-might.svg" width="48" alt=""> | Lithe · bending willow (agility ×2 · perception ×2 · might ×1) | `builds-agility-perception-might` |
| <img src="../packages/adventure/icons/builds-agility-perception-intellect.svg" width="48" alt=""> | Keen · falcon head (agility ×2 · perception ×2 · intellect ×1) | `builds-agility-perception-intellect` |
| <img src="../packages/adventure/icons/builds-agility-perception-charisma.svg" width="48" alt=""> | Poised · crane balancing on one foot (agility ×2 · perception ×2 · charisma ×1) | `builds-agility-perception-charisma` |
| <img src="../packages/adventure/icons/builds-agility-perception-luck.svg" width="48" alt=""> | Favored · hand holding star (agility ×2 · perception ×2 · luck ×1) | `builds-agility-perception-luck` |
| <img src="../packages/adventure/icons/builds-agility-intellect-might.svg" width="48" alt=""> | Swift · diving swallow (agility ×2 · intellect ×2 · might ×1) | `builds-agility-intellect-might` |
| <img src="../packages/adventure/icons/builds-agility-intellect-perception.svg" width="48" alt=""> | Precise · arrow in bullseye (agility ×2 · intellect ×2 · perception ×1) | `builds-agility-intellect-perception` |
| <img src="../packages/adventure/icons/builds-agility-intellect-charisma.svg" width="48" alt=""> | Graceful · swan (agility ×2 · intellect ×2 · charisma ×1) | `builds-agility-intellect-charisma` |
| <img src="../packages/adventure/icons/builds-agility-intellect-luck.svg" width="48" alt=""> | Serendipitous · shooting star (agility ×2 · intellect ×2 · luck ×1) | `builds-agility-intellect-luck` |
| <img src="../packages/adventure/icons/builds-agility-charisma-might.svg" width="48" alt=""> | Wily · coiled snake (agility ×2 · charisma ×2 · might ×1) | `builds-agility-charisma-might` |
| <img src="../packages/adventure/icons/builds-agility-charisma-perception.svg" width="48" alt=""> | Dapper · feathered cavalier hat (agility ×2 · charisma ×2 · perception ×1) | `builds-agility-charisma-perception` |
| <img src="../packages/adventure/icons/builds-agility-charisma-intellect.svg" width="48" alt=""> | Elegant · ornate goblet (agility ×2 · charisma ×2 · intellect ×1) | `builds-agility-charisma-intellect` |
| <img src="../packages/adventure/icons/builds-agility-charisma-luck.svg" width="48" alt=""> | Bountiful · overflowing cornucopia (agility ×2 · charisma ×2 · luck ×1) | `builds-agility-charisma-luck` |
| <img src="../packages/adventure/icons/builds-agility-luck-might.svg" width="48" alt=""> | Elusive · wisp of smoke (agility ×2 · luck ×2 · might ×1) | `builds-agility-luck-might` |
| <img src="../packages/adventure/icons/builds-agility-luck-perception.svg" width="48" alt=""> | Furtive · hooded face (agility ×2 · luck ×2 · perception ×1) | `builds-agility-luck-perception` |
| <img src="../packages/adventure/icons/builds-agility-luck-intellect.svg" width="48" alt=""> | Lustrous · shining pearl in shell (agility ×2 · luck ×2 · intellect ×1) | `builds-agility-luck-intellect` |
| <img src="../packages/adventure/icons/builds-agility-luck-charisma.svg" width="48" alt=""> | Fateful · hourglass (agility ×2 · luck ×2 · charisma ×1) | `builds-agility-luck-charisma` |
| <img src="../packages/adventure/icons/builds-perception-intellect-might.svg" width="48" alt=""> | Astute · lynx head (perception ×2 · intellect ×2 · might ×1) | `builds-perception-intellect-might` |
| <img src="../packages/adventure/icons/builds-perception-intellect-agility.svg" width="48" alt=""> | Calculated · abacus (perception ×2 · intellect ×2 · agility ×1) | `builds-perception-intellect-agility` |
| <img src="../packages/adventure/icons/builds-perception-intellect-charisma.svg" width="48" alt=""> | Refined · cut diamond (perception ×2 · intellect ×2 · charisma ×1) | `builds-perception-intellect-charisma` |
| <img src="../packages/adventure/icons/builds-perception-intellect-luck.svg" width="48" alt=""> | Sage · bearded wizard (perception ×2 · intellect ×2 · luck ×1) | `builds-perception-intellect-luck` |
| <img src="../packages/adventure/icons/builds-perception-charisma-might.svg" width="48" alt=""> | Composed · lotus flower (perception ×2 · charisma ×2 · might ×1) | `builds-perception-charisma-might` |
| <img src="../packages/adventure/icons/builds-perception-charisma-agility.svg" width="48" alt=""> | Courteous · handshake (perception ×2 · charisma ×2 · agility ×1) | `builds-perception-charisma-agility` |
| <img src="../packages/adventure/icons/builds-perception-charisma-intellect.svg" width="48" alt=""> | Majestic · spread-wing eagle (perception ×2 · charisma ×2 · intellect ×1) | `builds-perception-charisma-intellect` |
| <img src="../packages/adventure/icons/builds-perception-charisma-luck.svg" width="48" alt=""> | Auspicious · sunrise behind crescent moon (perception ×2 · charisma ×2 · luck ×1) | `builds-perception-charisma-luck` |
| <img src="../packages/adventure/icons/builds-perception-luck-might.svg" width="48" alt=""> | Watchful · open eye (perception ×2 · luck ×2 · might ×1) | `builds-perception-luck-might` |
| <img src="../packages/adventure/icons/builds-perception-luck-agility.svg" width="48" alt=""> | Wary · upright ears of wary deer (perception ×2 · luck ×2 · agility ×1) | `builds-perception-luck-agility` |
| <img src="../packages/adventure/icons/builds-perception-luck-intellect.svg" width="48" alt=""> | Immaculate · white lily (perception ×2 · luck ×2 · intellect ×1) | `builds-perception-luck-intellect` |
| <img src="../packages/adventure/icons/builds-perception-luck-charisma.svg" width="48" alt=""> | Opportune · key in lock (perception ×2 · luck ×2 · charisma ×1) | `builds-perception-luck-charisma` |
| <img src="../packages/adventure/icons/builds-intellect-charisma-might.svg" width="48" alt=""> | Scholarly · quill and inkwell (intellect ×2 · charisma ×2 · might ×1) | `builds-intellect-charisma-might` |
| <img src="../packages/adventure/icons/builds-intellect-charisma-agility.svg" width="48" alt=""> | Polished · shining mirror (intellect ×2 · charisma ×2 · agility ×1) | `builds-intellect-charisma-agility` |
| <img src="../packages/adventure/icons/builds-intellect-charisma-perception.svg" width="48" alt=""> | Erudite · scroll unfurled (intellect ×2 · charisma ×2 · perception ×1) | `builds-intellect-charisma-perception` |
| <img src="../packages/adventure/icons/builds-intellect-charisma-luck.svg" width="48" alt=""> | Provident · squirrel holding acorn (intellect ×2 · charisma ×2 · luck ×1) | `builds-intellect-charisma-luck` |
| <img src="../packages/adventure/icons/builds-intellect-luck-might.svg" width="48" alt=""> | Arcane · crescent magic wand (intellect ×2 · luck ×2 · might ×1) | `builds-intellect-luck-might` |
| <img src="../packages/adventure/icons/builds-intellect-luck-agility.svg" width="48" alt=""> | Omniscient · eye in triangle (intellect ×2 · luck ×2 · agility ×1) | `builds-intellect-luck-agility` |
| <img src="../packages/adventure/icons/builds-intellect-luck-perception.svg" width="48" alt=""> | Sly · grinning cat (intellect ×2 · luck ×2 · perception ×1) | `builds-intellect-luck-perception` |
| <img src="../packages/adventure/icons/builds-intellect-luck-charisma.svg" width="48" alt=""> | Premonitory · crystal ball (intellect ×2 · luck ×2 · charisma ×1) | `builds-intellect-luck-charisma` |
| <img src="../packages/adventure/icons/builds-charisma-luck-might.svg" width="48" alt=""> | Gilded · ornate gold leaf (charisma ×2 · luck ×2 · might ×1) | `builds-charisma-luck-might` |
| <img src="../packages/adventure/icons/builds-charisma-luck-agility.svg" width="48" alt=""> | Radiant · sunburst (charisma ×2 · luck ×2 · agility ×1) | `builds-charisma-luck-agility` |
| <img src="../packages/adventure/icons/builds-charisma-luck-perception.svg" width="48" alt=""> | Golden · stack of coins (charisma ×2 · luck ×2 · perception ×1) | `builds-charisma-luck-perception` |
| <img src="../packages/adventure/icons/builds-charisma-luck-intellect.svg" width="48" alt=""> | Splendid · peacock displaying tail (charisma ×2 · luck ×2 · intellect ×1) | `builds-charisma-luck-intellect` |

## Charms

| Mark | Meaning | Key |
| --- | --- | --- |
| <img src="../packages/adventure/icons/charms-charm.svg" width="48" alt=""> | Charm | `charms-charm` |
| <img src="../packages/adventure/icons/charms-distraction.svg" width="48" alt=""> | Distraction | `charms-distraction` |
| <img src="../packages/adventure/icons/charms-confusion.svg" width="48" alt=""> | Confusion | `charms-confusion` |
| <img src="../packages/adventure/icons/charms-doom.svg" width="48" alt=""> | Doom | `charms-doom` |

## Classes

| Mark | Meaning | Key |
| --- | --- | --- |
| <img src="../packages/adventure/icons/classes-bruiser.svg" width="48" alt=""> | Bruiser | `classes-bruiser` |
| <img src="../packages/adventure/icons/classes-assassin.svg" width="48" alt=""> | Assassin | `classes-assassin` |
| <img src="../packages/adventure/icons/classes-juggler.svg" width="48" alt=""> | Juggler | `classes-juggler` |
| <img src="../packages/adventure/icons/classes-warlock.svg" width="48" alt=""> | Warlock | `classes-warlock` |
| <img src="../packages/adventure/icons/classes-bard.svg" width="48" alt=""> | Bard | `classes-bard` |
| <img src="../packages/adventure/icons/classes-pyromancer.svg" width="48" alt=""> | Pyromancer | `classes-pyromancer` |
| <img src="../packages/adventure/icons/classes-duelist.svg" width="48" alt=""> | Duelist | `classes-duelist` |
| <img src="../packages/adventure/icons/classes-skirmisher.svg" width="48" alt=""> | Skirmisher | `classes-skirmisher` |
| <img src="../packages/adventure/icons/classes-sentinel.svg" width="48" alt=""> | Sentinel | `classes-sentinel` |
| <img src="../packages/adventure/icons/classes-brawler.svg" width="48" alt=""> | Brawler | `classes-brawler` |
| <img src="../packages/adventure/icons/classes-trickster.svg" width="48" alt=""> | Trickster | `classes-trickster` |
| <img src="../packages/adventure/icons/classes-reaver.svg" width="48" alt=""> | Reaver | `classes-reaver` |
| <img src="../packages/adventure/icons/classes-warden.svg" width="48" alt=""> | Warden | `classes-warden` |
| <img src="../packages/adventure/icons/classes-mauler.svg" width="48" alt=""> | Mauler | `classes-mauler` |
| <img src="../packages/adventure/icons/classes-monk.svg" width="48" alt=""> | Monk | `classes-monk` |
| <img src="../packages/adventure/icons/classes-templar.svg" width="48" alt=""> | Templar | `classes-templar` |
| <img src="../packages/adventure/icons/classes-corsair.svg" width="48" alt=""> | Corsair | `classes-corsair` |
| <img src="../packages/adventure/icons/classes-shieldbreaker.svg" width="48" alt=""> | Shieldbreaker | `classes-shieldbreaker` |
| <img src="../packages/adventure/icons/classes-falconer.svg" width="48" alt=""> | Falconer | `classes-falconer` |
| <img src="../packages/adventure/icons/classes-alchemist.svg" width="48" alt=""> | Alchemist | `classes-alchemist` |
| <img src="../packages/adventure/icons/classes-revenant-knight.svg" width="48" alt=""> | Revenant | `classes-revenant-knight` |
| <img src="../packages/adventure/icons/classes-berserker.svg" width="48" alt=""> | Berserker | `classes-berserker` |

## Combat

| Mark | Meaning | Key |
| --- | --- | --- |
| <img src="../packages/adventure/icons/combat-flee.svg" width="48" alt=""> | Flee | `combat-flee` |
| <img src="../packages/adventure/icons/combat-miss.svg" width="48" alt=""> | Miss | `combat-miss` |
| <img src="../packages/adventure/icons/combat-stun.svg" width="48" alt=""> | Stun | `combat-stun` |
| <img src="../packages/adventure/icons/combat-armor-decay.svg" width="48" alt=""> | Armor decay | `combat-armor-decay` |
| <img src="../packages/adventure/icons/combat-natural-armor.svg" width="48" alt=""> | Natural armor | `combat-natural-armor` |
| <img src="../packages/adventure/icons/combat-mending.svg" width="48" alt=""> | Mending | `combat-mending` |
| <img src="../packages/adventure/icons/combat-armor-broken.svg" width="48" alt=""> | Armor broken | `combat-armor-broken` |
| <img src="../packages/adventure/icons/combat-guard.svg" width="48" alt=""> | Guard | `combat-guard` |
| <img src="../packages/adventure/icons/combat-healing.svg" width="48" alt=""> | Healing | `combat-healing` |
| <img src="../packages/adventure/icons/combat-attack.svg" width="48" alt=""> | Attack | `combat-attack` |
| <img src="../packages/adventure/icons/combat-defend.svg" width="48" alt=""> | Defend | `combat-defend` |
| <img src="../packages/adventure/icons/combat-prepare.svg" width="48" alt=""> | Prepare | `combat-prepare` |
| <img src="../packages/adventure/icons/combat-trade-blows.svg" width="48" alt=""> | Trade blows | `combat-trade-blows` |
| <img src="../packages/adventure/icons/combat-armor.svg" width="48" alt=""> | Armor | `combat-armor` |
| <img src="../packages/adventure/icons/combat-block.svg" width="48" alt=""> | Block | `combat-block` |
| <img src="../packages/adventure/icons/combat-absorb.svg" width="48" alt=""> | Absorb | `combat-absorb` |
| <img src="../packages/adventure/icons/combat-landed-blow.svg" width="48" alt=""> | Landed blow | `combat-landed-blow` |
| <img src="../packages/adventure/icons/combat-slain.svg" width="48" alt=""> | Slain | `combat-slain` |
| <img src="../packages/adventure/icons/combat-round.svg" width="48" alt=""> | Round | `combat-round` |
| <img src="../packages/adventure/icons/combat-versus.svg" width="48" alt=""> | Versus | `combat-versus` |
| <img src="../packages/adventure/icons/combat-death.svg" width="48" alt=""> | Death | `combat-death` |
| <img src="../packages/adventure/icons/combat-enemy-fled.svg" width="48" alt=""> | Enemy fled | `combat-enemy-fled` |
| <img src="../packages/adventure/icons/combat-player-fled.svg" width="48" alt=""> | Player fled | `combat-player-fled` |
| <img src="../packages/adventure/icons/combat-withdraw.svg" width="48" alt=""> | Withdraw | `combat-withdraw` |
| <img src="../packages/adventure/icons/combat-stolen-action.svg" width="48" alt=""> | Stolen action | `combat-stolen-action` |
| <img src="../packages/adventure/icons/combat-pursuit.svg" width="48" alt=""> | Pursuit | `combat-pursuit` |
| <img src="../packages/adventure/icons/combat-recoil.svg" width="48" alt=""> | Recoil | `combat-recoil` |
| <img src="../packages/adventure/icons/combat-extra-attack.svg" width="48" alt=""> | Extra attack | `combat-extra-attack` |
| <img src="../packages/adventure/icons/combat-critical-damage.svg" width="48" alt=""> | Critical damage | `combat-critical-damage` |

## Controls

| Mark | Meaning | Key |
| --- | --- | --- |
| <img src="../packages/adventure/icons/controls-continue.svg" width="48" alt=""> | Continue previous adventure · bookmarked book with play mark | `controls-continue` |
| <img src="../packages/adventure/icons/controls-leave-game.svg" width="48" alt=""> | Leave the game · exit through an arched doorway | `controls-leave-game` |
| <img src="../packages/adventure/icons/controls-back.svg" width="48" alt=""> | Back | `controls-back` |
| <img src="../packages/adventure/icons/controls-gain.svg" width="48" alt=""> | Pick up / gain · hand gripping a rising gem | `controls-gain` |
| <img src="../packages/adventure/icons/controls-lose.svg" width="48" alt=""> | Drop / lose · open hand releasing a falling gem | `controls-lose` |
| <img src="../packages/adventure/icons/controls-more.svg" width="48" alt=""> | More | `controls-more` |
| <img src="../packages/adventure/icons/controls-less.svg" width="48" alt=""> | Less | `controls-less` |
| <img src="../packages/adventure/icons/controls-stat-point.svg" width="48" alt=""> | Stat point | `controls-stat-point` |
| <img src="../packages/adventure/icons/controls-keep.svg" width="48" alt=""> | Keep | `controls-keep` |
| <img src="../packages/adventure/icons/controls-leave-item.svg" width="48" alt=""> | Leave item | `controls-leave-item` |
| <img src="../packages/adventure/icons/controls-swap.svg" width="48" alt=""> | Swap | `controls-swap` |
| <img src="../packages/adventure/icons/controls-choose.svg" width="48" alt=""> | Choose | `controls-choose` |
| <img src="../packages/adventure/icons/controls-auto-play.svg" width="48" alt=""> | Auto play | `controls-auto-play` |
| <img src="../packages/adventure/icons/controls-stop.svg" width="48" alt=""> | Stop | `controls-stop` |
| <img src="../packages/adventure/icons/controls-add.svg" width="48" alt=""> | Add | `controls-add` |
| <img src="../packages/adventure/icons/controls-remove.svg" width="48" alt=""> | Remove | `controls-remove` |
| <img src="../packages/adventure/icons/controls-buy.svg" width="48" alt=""> | Buy | `controls-buy` |
| <img src="../packages/adventure/icons/controls-sell.svg" width="48" alt=""> | Sell | `controls-sell` |
| <img src="../packages/adventure/icons/controls-spend.svg" width="48" alt=""> | Spend | `controls-spend` |
| <img src="../packages/adventure/icons/controls-skip.svg" width="48" alt=""> | Skip | `controls-skip` |
| <img src="../packages/adventure/icons/controls-unlocked.svg" width="48" alt=""> | Unlocked | `controls-unlocked` |
| <img src="../packages/adventure/icons/controls-help.svg" width="48" alt=""> | Help | `controls-help` |
| <img src="../packages/adventure/icons/controls-character.svg" width="48" alt=""> | Character | `controls-character` |
| <img src="../packages/adventure/icons/controls-progress.svg" width="48" alt=""> | Progress | `controls-progress` |
| <img src="../packages/adventure/icons/controls-settings.svg" width="48" alt=""> | Settings | `controls-settings` |

## Derived

| Mark | Meaning | Key |
| --- | --- | --- |
| <img src="../packages/adventure/icons/derived-damage.svg" width="48" alt=""> | Damage | `derived-damage` |
| <img src="../packages/adventure/icons/derived-hit.svg" width="48" alt=""> | Hit | `derived-hit` |
| <img src="../packages/adventure/icons/derived-crit.svg" width="48" alt=""> | Crit | `derived-crit` |
| <img src="../packages/adventure/icons/derived-dodge.svg" width="48" alt=""> | Dodge | `derived-dodge` |
| <img src="../packages/adventure/icons/derived-actions.svg" width="48" alt=""> | Actions | `derived-actions` |
| <img src="../packages/adventure/icons/derived-health.svg" width="48" alt=""> | Health | `derived-health` |
| <img src="../packages/adventure/icons/derived-encounter-choices.svg" width="48" alt=""> | Encounter choices | `derived-encounter-choices` |
| <img src="../packages/adventure/icons/derived-offers.svg" width="48" alt=""> | Offers | `derived-offers` |

## Enemies

| Mark | Meaning | Key |
| --- | --- | --- |
| <img src="../packages/adventure/icons/enemies-goblin.svg" width="48" alt=""> | Goblin | `enemies-goblin` |
| <img src="../packages/adventure/icons/enemies-orc.svg" width="48" alt=""> | Orc | `enemies-orc` |
| <img src="../packages/adventure/icons/enemies-wolf.svg" width="48" alt=""> | Wolf | `enemies-wolf` |
| <img src="../packages/adventure/icons/enemies-bear.svg" width="48" alt=""> | Bear | `enemies-bear` |
| <img src="../packages/adventure/icons/enemies-spider.svg" width="48" alt=""> | Spider | `enemies-spider` |
| <img src="../packages/adventure/icons/enemies-troll.svg" width="48" alt=""> | Troll | `enemies-troll` |
| <img src="../packages/adventure/icons/enemies-wraith.svg" width="48" alt=""> | Wraith | `enemies-wraith` |
| <img src="../packages/adventure/icons/enemies-kobold.svg" width="48" alt=""> | Kobold | `enemies-kobold` |
| <img src="../packages/adventure/icons/enemies-harpy.svg" width="48" alt=""> | Harpy | `enemies-harpy` |
| <img src="../packages/adventure/icons/enemies-ogre.svg" width="48" alt=""> | Ogre | `enemies-ogre` |
| <img src="../packages/adventure/icons/enemies-imp.svg" width="48" alt=""> | Imp | `enemies-imp` |
| <img src="../packages/adventure/icons/enemies-serpent.svg" width="48" alt=""> | Serpent | `enemies-serpent` |
| <img src="../packages/adventure/icons/enemies-golem.svg" width="48" alt=""> | Golem | `enemies-golem` |
| <img src="../packages/adventure/icons/enemies-ghoul.svg" width="48" alt=""> | Ghoul | `enemies-ghoul` |
| <img src="../packages/adventure/icons/enemies-boar.svg" width="48" alt=""> | Boar | `enemies-boar` |
| <img src="../packages/adventure/icons/enemies-drake.svg" width="48" alt=""> | Drake | `enemies-drake` |
| <img src="../packages/adventure/icons/enemies-basilisk.svg" width="48" alt=""> | Basilisk | `enemies-basilisk` |
| <img src="../packages/adventure/icons/enemies-gargoyle.svg" width="48" alt=""> | Gargoyle | `enemies-gargoyle` |
| <img src="../packages/adventure/icons/enemies-slime.svg" width="48" alt=""> | Slime | `enemies-slime` |
| <img src="../packages/adventure/icons/enemies-manticore.svg" width="48" alt=""> | Manticore | `enemies-manticore` |
| <img src="../packages/adventure/icons/enemies-wisp.svg" width="48" alt=""> | Wisp | `enemies-wisp` |
| <img src="../packages/adventure/icons/enemies-minotaur.svg" width="48" alt=""> | Minotaur | `enemies-minotaur` |
| <img src="../packages/adventure/icons/enemies-shade.svg" width="48" alt=""> | Shade | `enemies-shade` |
| <img src="../packages/adventure/icons/enemies-lich.svg" width="48" alt=""> | Lich | `enemies-lich` |
| <img src="../packages/adventure/icons/enemies-swarm.svg" width="48" alt=""> | Swarm | `enemies-swarm` |

## Hazards

| Mark | Meaning | Key |
| --- | --- | --- |
| <img src="../packages/adventure/icons/hazards-ambush.svg" width="48" alt=""> | Ambush | `hazards-ambush` |
| <img src="../packages/adventure/icons/hazards-hardy.svg" width="48" alt=""> | Hardy | `hazards-hardy` |
| <img src="../packages/adventure/icons/hazards-vigilant.svg" width="48" alt=""> | Vigilant | `hazards-vigilant` |
| <img src="../packages/adventure/icons/hazards-fever.svg" width="48" alt=""> | Fever | `hazards-fever` |
| <img src="../packages/adventure/icons/hazards-searing.svg" width="48" alt=""> | Searing | `hazards-searing` |
| <img src="../packages/adventure/icons/hazards-elusive.svg" width="48" alt=""> | Elusive | `hazards-elusive` |

## Health bands

| Mark | Meaning | Key |
| --- | --- | --- |
| <img src="../packages/adventure/icons/health-bands-healthy.svg" width="48" alt=""> | Healthy (At least ⅔ health) | `health-bands-healthy` |
| <img src="../packages/adventure/icons/health-bands-target-healthy.svg" width="48" alt=""> | Target healthy | `health-bands-target-healthy` |
| <img src="../packages/adventure/icons/health-bands-injured.svg" width="48" alt=""> | Injured (Below ⅔ health, including maimed) | `health-bands-injured` |
| <img src="../packages/adventure/icons/health-bands-target-injured.svg" width="48" alt=""> | Target injured | `health-bands-target-injured` |
| <img src="../packages/adventure/icons/health-bands-maimed.svg" width="48" alt=""> | Maimed (Below ⅓ health) | `health-bands-maimed` |
| <img src="../packages/adventure/icons/health-bands-target-maimed.svg" width="48" alt=""> | Target maimed | `health-bands-target-maimed` |

## Holdings

| Mark | Meaning | Key |
| --- | --- | --- |
| <img src="../packages/adventure/icons/holdings-damage-per-item.svg" width="48" alt=""> | Damage per item | `holdings-damage-per-item` |
| <img src="../packages/adventure/icons/holdings-damage-per-trait.svg" width="48" alt=""> | Damage per trait | `holdings-damage-per-trait` |
| <img src="../packages/adventure/icons/holdings-hit-per-item.svg" width="48" alt=""> | Hit per item | `holdings-hit-per-item` |
| <img src="../packages/adventure/icons/holdings-hit-per-trait.svg" width="48" alt=""> | Hit per trait | `holdings-hit-per-trait` |
| <img src="../packages/adventure/icons/holdings-crit-per-item.svg" width="48" alt=""> | Crit per item | `holdings-crit-per-item` |
| <img src="../packages/adventure/icons/holdings-crit-per-trait.svg" width="48" alt=""> | Crit per trait | `holdings-crit-per-trait` |
| <img src="../packages/adventure/icons/holdings-dodge-per-item.svg" width="48" alt=""> | Dodge per item | `holdings-dodge-per-item` |
| <img src="../packages/adventure/icons/holdings-dodge-per-trait.svg" width="48" alt=""> | Dodge per trait | `holdings-dodge-per-trait` |
| <img src="../packages/adventure/icons/holdings-actions-per-item.svg" width="48" alt=""> | Actions per item | `holdings-actions-per-item` |
| <img src="../packages/adventure/icons/holdings-actions-per-trait.svg" width="48" alt=""> | Actions per trait | `holdings-actions-per-trait` |
| <img src="../packages/adventure/icons/holdings-health-per-item.svg" width="48" alt=""> | Health per item | `holdings-health-per-item` |
| <img src="../packages/adventure/icons/holdings-health-per-trait.svg" width="48" alt=""> | Health per trait | `holdings-health-per-trait` |
| <img src="../packages/adventure/icons/holdings-encounter-choices-per-item.svg" width="48" alt=""> | Encounter choices per item | `holdings-encounter-choices-per-item` |
| <img src="../packages/adventure/icons/holdings-encounter-choices-per-trait.svg" width="48" alt=""> | Encounter choices per trait | `holdings-encounter-choices-per-trait` |
| <img src="../packages/adventure/icons/holdings-offers-per-item.svg" width="48" alt=""> | Offers per item | `holdings-offers-per-item` |
| <img src="../packages/adventure/icons/holdings-offers-per-trait.svg" width="48" alt=""> | Offers per trait | `holdings-offers-per-trait` |

## Items

| Mark | Meaning | Key |
| --- | --- | --- |
| <img src="../packages/adventure/icons/items-boiled-leather-jerkin.svg" width="48" alt=""> | Boiled Leather Jerkin | `items-boiled-leather-jerkin` |
| <img src="../packages/adventure/icons/items-oaken-shield.svg" width="48" alt=""> | Oaken Shield | `items-oaken-shield` |
| <img src="../packages/adventure/icons/items-plated-greaves.svg" width="48" alt=""> | Plated Greaves | `items-plated-greaves` |
| <img src="../packages/adventure/icons/items-bonemail.svg" width="48" alt=""> | Bonemail | `items-bonemail` |
| <img src="../packages/adventure/icons/items-tinkers-harness.svg" width="48" alt=""> | Tinker's Harness | `items-tinkers-harness` |
| <img src="../packages/adventure/icons/items-spyglass.svg" width="48" alt=""> | Spyglass | `items-spyglass` |
| <img src="../packages/adventure/icons/items-surveyors-rod.svg" width="48" alt=""> | Surveyor's Rod | `items-surveyors-rod` |
| <img src="../packages/adventure/icons/items-brass-compass.svg" width="48" alt=""> | Brass Compass | `items-brass-compass` |
| <img src="../packages/adventure/icons/items-chain-coif.svg" width="48" alt=""> | Chain Coif | `items-chain-coif` |
| <img src="../packages/adventure/icons/items-hunters-quiver.svg" width="48" alt=""> | Hunter's Quiver | `items-hunters-quiver` |
| <img src="../packages/adventure/icons/items-glass-phial.svg" width="48" alt=""> | Glass Phial | `items-glass-phial` |
| <img src="../packages/adventure/icons/items-thock-keycap.svg" width="48" alt=""> | Thock Keycap | `items-thock-keycap` |
| <img src="../packages/adventure/icons/items-cinder-flask.svg" width="48" alt=""> | Cinder Flask | `items-cinder-flask` |
| <img src="../packages/adventure/icons/items-ravens-feather.svg" width="48" alt=""> | Raven's Feather | `items-ravens-feather` |
| <img src="../packages/adventure/icons/items-salted-rations.svg" width="48" alt=""> | Salted Rations | `items-salted-rations` |
| <img src="../packages/adventure/icons/items-iron-knuckles.svg" width="48" alt=""> | Iron Knuckles | `items-iron-knuckles` |
| <img src="../packages/adventure/icons/items-whetstone.svg" width="48" alt=""> | Whetstone | `items-whetstone` |
| <img src="../packages/adventure/icons/items-cracked-hourglass.svg" width="48" alt=""> | Cracked Hourglass | `items-cracked-hourglass` |
| <img src="../packages/adventure/icons/items-warhorn.svg" width="48" alt=""> | Warhorn | `items-warhorn` |
| <img src="../packages/adventure/icons/items-scaled-bracers.svg" width="48" alt=""> | Scaled Bracers | `items-scaled-bracers` |
| <img src="../packages/adventure/icons/items-lucky-copper-coin.svg" width="48" alt=""> | Lucky Copper Coin | `items-lucky-copper-coin` |
| <img src="../packages/adventure/icons/items-gamblers-dice.svg" width="48" alt=""> | Gambler's Dice | `items-gamblers-dice` |
| <img src="../packages/adventure/icons/items-bronze-talisman.svg" width="48" alt=""> | Bronze Talisman | `items-bronze-talisman` |
| <img src="../packages/adventure/icons/items-widows-locket.svg" width="48" alt=""> | Widow's Locket | `items-widows-locket` |
| <img src="../packages/adventure/icons/items-nail-clipper.svg" width="48" alt=""> | Nail Clipper | `items-nail-clipper` |
| <img src="../packages/adventure/icons/items-duelists-cape.svg" width="48" alt=""> | Duelist's Cape | `items-duelists-cape` |
| <img src="../packages/adventure/icons/items-featherweight-boots.svg" width="48" alt=""> | Featherweight Boots | `items-featherweight-boots` |
| <img src="../packages/adventure/icons/items-silk-wraps.svg" width="48" alt=""> | Silk Wraps | `items-silk-wraps` |
| <img src="../packages/adventure/icons/items-iron-buckler.svg" width="48" alt=""> | Iron Buckler | `items-iron-buckler` |
| <img src="../packages/adventure/icons/items-duelists-chalk.svg" width="48" alt=""> | Duelist's Chalk | `items-duelists-chalk` |

## Journey

| Mark | Meaning | Key |
| --- | --- | --- |
| <img src="../packages/adventure/icons/journey-start.svg" width="48" alt=""> | Start | `journey-start` |
| <img src="../packages/adventure/icons/journey-press-on.svg" width="48" alt=""> | Press on | `journey-press-on` |
| <img src="../packages/adventure/icons/journey-camp.svg" width="48" alt=""> | Camp | `journey-camp` |
| <img src="../packages/adventure/icons/journey-outpost.svg" width="48" alt=""> | Outpost | `journey-outpost` |
| <img src="../packages/adventure/icons/journey-the-road.svg" width="48" alt=""> | The road | `journey-the-road` |
| <img src="../packages/adventure/icons/journey-open-encounter.svg" width="48" alt=""> | Open encounter | `journey-open-encounter` |
| <img src="../packages/adventure/icons/journey-gold.svg" width="48" alt=""> | Gold | `journey-gold` |
| <img src="../packages/adventure/icons/journey-motes.svg" width="48" alt=""> | Motes | `journey-motes` |
| <img src="../packages/adventure/icons/journey-fame.svg" width="48" alt=""> | Fame | `journey-fame` |
| <img src="../packages/adventure/icons/journey-tier.svg" width="48" alt=""> | Tier | `journey-tier` |
| <img src="../packages/adventure/icons/journey-games-started.svg" width="48" alt=""> | Games started | `journey-games-started` |
| <img src="../packages/adventure/icons/journey-market.svg" width="48" alt=""> | Market | `journey-market` |
| <img src="../packages/adventure/icons/journey-oracle.svg" width="48" alt=""> | Oracle | `journey-oracle` |
| <img src="../packages/adventure/icons/journey-search-remains.svg" width="48" alt=""> | Search remains | `journey-search-remains` |
| <img src="../packages/adventure/icons/journey-locked.svg" width="48" alt=""> | Locked | `journey-locked` |
| <img src="../packages/adventure/icons/journey-trader.svg" width="48" alt=""> | Trader | `journey-trader` |
| <img src="../packages/adventure/icons/journey-rest.svg" width="48" alt=""> | Rest | `journey-rest` |
| <img src="../packages/adventure/icons/journey-study.svg" width="48" alt=""> | Study | `journey-study` |
| <img src="../packages/adventure/icons/journey-loot.svg" width="48" alt=""> | Loot | `journey-loot` |
| <img src="../packages/adventure/icons/journey-traits.svg" width="48" alt=""> | Traits | `journey-traits` |
| <img src="../packages/adventure/icons/journey-explore.svg" width="48" alt=""> | Explore | `journey-explore` |
| <img src="../packages/adventure/icons/journey-items.svg" width="48" alt=""> | Items | `journey-items` |
| <img src="../packages/adventure/icons/journey-adventure.svg" width="48" alt=""> | Adventure | `journey-adventure` |
| <img src="../packages/adventure/icons/journey-record.svg" width="48" alt=""> | Record | `journey-record` |

## Moves

| Mark | Meaning | Key |
| --- | --- | --- |
| <img src="../packages/adventure/icons/moves-bruiser-haymaker.svg" width="48" alt=""> | Haymaker | `moves-bruiser-haymaker` |
| <img src="../packages/adventure/icons/moves-bruiser-shrugoff.svg" width="48" alt=""> | Shrug It Off | `moves-bruiser-shrugoff` |
| <img src="../packages/adventure/icons/moves-assassin-execute.svg" width="48" alt=""> | Execute | `moves-assassin-execute` |
| <img src="../packages/adventure/icons/moves-assassin-ambush.svg" width="48" alt=""> | Ambush | `moves-assassin-ambush` |
| <img src="../packages/adventure/icons/moves-assassin-backstab.svg" width="48" alt=""> | Backstab | `moves-assassin-backstab` |
| <img src="../packages/adventure/icons/moves-assassin-fade.svg" width="48" alt=""> | Fade | `moves-assassin-fade` |
| <img src="../packages/adventure/icons/moves-juggler-cascade.svg" width="48" alt=""> | Cascade | `moves-juggler-cascade` |
| <img src="../packages/adventure/icons/moves-juggler-flurry.svg" width="48" alt=""> | Flurry | `moves-juggler-flurry` |
| <img src="../packages/adventure/icons/moves-juggler-deflect.svg" width="48" alt=""> | Deflect | `moves-juggler-deflect` |
| <img src="../packages/adventure/icons/moves-warlock-hex.svg" width="48" alt=""> | Hex | `moves-warlock-hex` |
| <img src="../packages/adventure/icons/moves-warlock-sap.svg" width="48" alt=""> | Sap Will | `moves-warlock-sap` |
| <img src="../packages/adventure/icons/moves-bard-mockery.svg" width="48" alt=""> | Mockery | `moves-bard-mockery` |
| <img src="../packages/adventure/icons/moves-bard-bladedance.svg" width="48" alt=""> | Blade Dance | `moves-bard-bladedance` |
| <img src="../packages/adventure/icons/moves-pyromancer-scorch.svg" width="48" alt=""> | Scorch | `moves-pyromancer-scorch` |
| <img src="../packages/adventure/icons/moves-pyromancer-backdraft.svg" width="48" alt=""> | Backdraft | `moves-pyromancer-backdraft` |
| <img src="../packages/adventure/icons/moves-duelist-riposte.svg" width="48" alt=""> | Riposte | `moves-duelist-riposte` |
| <img src="../packages/adventure/icons/moves-duelist-lunge.svg" width="48" alt=""> | Lunge | `moves-duelist-lunge` |
| <img src="../packages/adventure/icons/moves-skirmisher-harry.svg" width="48" alt=""> | Harry | `moves-skirmisher-harry` |
| <img src="../packages/adventure/icons/moves-skirmisher-dirtyfighting.svg" width="48" alt=""> | Dirty Fighting | `moves-skirmisher-dirtyfighting` |
| <img src="../packages/adventure/icons/moves-sentinel-bulwark.svg" width="48" alt=""> | Bulwark | `moves-sentinel-bulwark` |
| <img src="../packages/adventure/icons/moves-sentinel-brace.svg" width="48" alt=""> | Brace | `moves-sentinel-brace` |
| <img src="../packages/adventure/icons/moves-brawler-grapple.svg" width="48" alt=""> | Grapple | `moves-brawler-grapple` |
| <img src="../packages/adventure/icons/moves-brawler-secondwind.svg" width="48" alt=""> | Second Wind | `moves-brawler-secondwind` |
| <img src="../packages/adventure/icons/moves-brawler-clinch.svg" width="48" alt=""> | Clinch | `moves-brawler-clinch` |
| <img src="../packages/adventure/icons/moves-trickster-sleight.svg" width="48" alt=""> | Sleight | `moves-trickster-sleight` |
| <img src="../packages/adventure/icons/moves-trickster-vanish.svg" width="48" alt=""> | Vanish | `moves-trickster-vanish` |
| <img src="../packages/adventure/icons/moves-reaver-cleave.svg" width="48" alt=""> | Cleave | `moves-reaver-cleave` |
| <img src="../packages/adventure/icons/moves-reaver-bloodguard.svg" width="48" alt=""> | Blood Guard | `moves-reaver-bloodguard` |
| <img src="../packages/adventure/icons/moves-warden-entangle.svg" width="48" alt=""> | Entangle | `moves-warden-entangle` |
| <img src="../packages/adventure/icons/moves-warden-rootstand.svg" width="48" alt=""> | Rootstand | `moves-warden-rootstand` |
| <img src="../packages/adventure/icons/moves-mauler-stunning-blow.svg" width="48" alt=""> | Stunning Blow | `moves-mauler-stunning-blow` |
| <img src="../packages/adventure/icons/moves-mauler-roll.svg" width="48" alt=""> | Roll With It | `moves-mauler-roll` |
| <img src="../packages/adventure/icons/moves-monk-hundredhands.svg" width="48" alt=""> | Hundred Hands | `moves-monk-hundredhands` |
| <img src="../packages/adventure/icons/moves-monk-flow.svg" width="48" alt=""> | Flow | `moves-monk-flow` |
| <img src="../packages/adventure/icons/moves-templar-condemn.svg" width="48" alt=""> | Condemn | `moves-templar-condemn` |
| <img src="../packages/adventure/icons/moves-templar-absolve.svg" width="48" alt=""> | Absolve | `moves-templar-absolve` |
| <img src="../packages/adventure/icons/moves-templar-smite.svg" width="48" alt=""> | Smite | `moves-templar-smite` |
| <img src="../packages/adventure/icons/moves-corsair-broadside.svg" width="48" alt=""> | Broadside | `moves-corsair-broadside` |
| <img src="../packages/adventure/icons/moves-corsair-gotcha.svg" width="48" alt=""> | Gotcha! | `moves-corsair-gotcha` |
| <img src="../packages/adventure/icons/moves-shieldbreaker-sunder.svg" width="48" alt=""> | Sunder | `moves-shieldbreaker-sunder` |
| <img src="../packages/adventure/icons/moves-shieldbreaker-pry.svg" width="48" alt=""> | Pry | `moves-shieldbreaker-pry` |
| <img src="../packages/adventure/icons/moves-shieldbreaker-bash.svg" width="48" alt=""> | Shield Bash | `moves-shieldbreaker-bash` |
| <img src="../packages/adventure/icons/moves-falconer-stoop.svg" width="48" alt=""> | Stoop | `moves-falconer-stoop` |
| <img src="../packages/adventure/icons/moves-falconer-harass.svg" width="48" alt=""> | Harass | `moves-falconer-harass` |
| <img src="../packages/adventure/icons/moves-falconer-screen.svg" width="48" alt=""> | Screen | `moves-falconer-screen` |
| <img src="../packages/adventure/icons/moves-alchemist-vitriol.svg" width="48" alt=""> | Vitriol | `moves-alchemist-vitriol` |
| <img src="../packages/adventure/icons/moves-alchemist-smoke.svg" width="48" alt=""> | Smoke | `moves-alchemist-smoke` |
| <img src="../packages/adventure/icons/moves-revenant-grudge.svg" width="48" alt=""> | Grudge | `moves-revenant-grudge` |
| <img src="../packages/adventure/icons/moves-revenant-endure.svg" width="48" alt=""> | Endure | `moves-revenant-endure` |
| <img src="../packages/adventure/icons/moves-berserker-frenzy.svg" width="48" alt=""> | Frenzy | `moves-berserker-frenzy` |
| <img src="../packages/adventure/icons/moves-berserker-reckless.svg" width="48" alt=""> | Reckless Swing | `moves-berserker-reckless` |
| <img src="../packages/adventure/icons/moves-berserker-rage.svg" width="48" alt=""> | Rage | `moves-berserker-rage` |

## Own health

| Mark | Meaning | Key |
| --- | --- | --- |
| <img src="../packages/adventure/icons/own-health-damage-while-healthy.svg" width="48" alt=""> | Damage while healthy | `own-health-damage-while-healthy` |
| <img src="../packages/adventure/icons/own-health-damage-while-injured.svg" width="48" alt=""> | Damage while injured | `own-health-damage-while-injured` |
| <img src="../packages/adventure/icons/own-health-damage-while-maimed.svg" width="48" alt=""> | Damage while maimed | `own-health-damage-while-maimed` |
| <img src="../packages/adventure/icons/own-health-hit-while-healthy.svg" width="48" alt=""> | Hit while healthy | `own-health-hit-while-healthy` |
| <img src="../packages/adventure/icons/own-health-hit-while-injured.svg" width="48" alt=""> | Hit while injured | `own-health-hit-while-injured` |
| <img src="../packages/adventure/icons/own-health-hit-while-maimed.svg" width="48" alt=""> | Hit while maimed | `own-health-hit-while-maimed` |
| <img src="../packages/adventure/icons/own-health-crit-while-healthy.svg" width="48" alt=""> | Crit while healthy | `own-health-crit-while-healthy` |
| <img src="../packages/adventure/icons/own-health-crit-while-injured.svg" width="48" alt=""> | Crit while injured | `own-health-crit-while-injured` |
| <img src="../packages/adventure/icons/own-health-crit-while-maimed.svg" width="48" alt=""> | Crit while maimed | `own-health-crit-while-maimed` |
| <img src="../packages/adventure/icons/own-health-dodge-while-healthy.svg" width="48" alt=""> | Dodge while healthy | `own-health-dodge-while-healthy` |
| <img src="../packages/adventure/icons/own-health-dodge-while-injured.svg" width="48" alt=""> | Dodge while injured | `own-health-dodge-while-injured` |
| <img src="../packages/adventure/icons/own-health-dodge-while-maimed.svg" width="48" alt=""> | Dodge while maimed | `own-health-dodge-while-maimed` |
| <img src="../packages/adventure/icons/own-health-actions-while-healthy.svg" width="48" alt=""> | Actions while healthy | `own-health-actions-while-healthy` |
| <img src="../packages/adventure/icons/own-health-actions-while-injured.svg" width="48" alt=""> | Actions while injured | `own-health-actions-while-injured` |
| <img src="../packages/adventure/icons/own-health-actions-while-maimed.svg" width="48" alt=""> | Actions while maimed | `own-health-actions-while-maimed` |

## Peoples

| Mark | Meaning | Key |
| --- | --- | --- |
| <img src="../packages/adventure/icons/peoples-masurian.svg" width="48" alt=""> | Masurian | `peoples-masurian` |
| <img src="../packages/adventure/icons/peoples-davalian.svg" width="48" alt=""> | Davalian | `peoples-davalian` |
| <img src="../packages/adventure/icons/peoples-mertok.svg" width="48" alt=""> | Mertok | `peoples-mertok` |
| <img src="../packages/adventure/icons/peoples-ysmari.svg" width="48" alt=""> | Ysmari | `peoples-ysmari` |
| <img src="../packages/adventure/icons/peoples-korrun.svg" width="48" alt=""> | Korrun | `peoples-korrun` |
| <img src="../packages/adventure/icons/peoples-thessil.svg" width="48" alt=""> | Thessil | `peoples-thessil` |
| <img src="../packages/adventure/icons/peoples-brannoch.svg" width="48" alt=""> | Brannoch | `peoples-brannoch` |
| <img src="../packages/adventure/icons/peoples-saoric.svg" width="48" alt=""> | Saoric | `peoples-saoric` |
| <img src="../packages/adventure/icons/peoples-velkar.svg" width="48" alt=""> | Velkar | `peoples-velkar` |

## Ranks

| Mark | Meaning | Key |
| --- | --- | --- |
| <img src="../packages/adventure/icons/ranks-runt.svg" width="48" alt=""> | Runt | `ranks-runt` |
| <img src="../packages/adventure/icons/ranks-regular.svg" width="48" alt=""> | Regular | `ranks-regular` |
| <img src="../packages/adventure/icons/ranks-elite.svg" width="48" alt=""> | Elite | `ranks-elite` |
| <img src="../packages/adventure/icons/ranks-pack.svg" width="48" alt=""> | Pack | `ranks-pack` |

## Regions

| Mark | Meaning | Key |
| --- | --- | --- |
| <img src="../packages/adventure/icons/regions-caves.svg" width="48" alt=""> | A sprawling cave system | `regions-caves` |
| <img src="../packages/adventure/icons/regions-foothills.svg" width="48" alt=""> | The foothills of a snowy range | `regions-foothills` |
| <img src="../packages/adventure/icons/regions-ruins.svg" width="48" alt=""> | A city gone to ruin | `regions-ruins` |
| <img src="../packages/adventure/icons/regions-fen.svg" width="48" alt=""> | A fever-ridden fen | `regions-fen` |
| <img src="../packages/adventure/icons/regions-wastes.svg" width="48" alt=""> | The ember wastes | `regions-wastes` |
| <img src="../packages/adventure/icons/regions-island.svg" width="48" alt=""> | A remote island | `regions-island` |

## Rules

| Mark | Meaning | Key |
| --- | --- | --- |
| <img src="../packages/adventure/icons/rules-split.svg" width="48" alt=""> | Split | `rules-split` |
| <img src="../packages/adventure/icons/rules-magical.svg" width="48" alt=""> | Magical | `rules-magical` |
| <img src="../packages/adventure/icons/rules-chance.svg" width="48" alt=""> | Chance | `rules-chance` |
| <img src="../packages/adventure/icons/rules-engage.svg" width="48" alt=""> | Engage | `rules-engage` |
| <img src="../packages/adventure/icons/rules-initial.svg" width="48" alt=""> | Initial | `rules-initial` |
| <img src="../packages/adventure/icons/rules-final.svg" width="48" alt=""> | Final | `rules-final` |
| <img src="../packages/adventure/icons/rules-always.svg" width="48" alt=""> | Always | `rules-always` |
| <img src="../packages/adventure/icons/rules-self.svg" width="48" alt=""> | Self | `rules-self` |
| <img src="../packages/adventure/icons/rules-target.svg" width="48" alt=""> | Target | `rules-target` |
| <img src="../packages/adventure/icons/rules-stack.svg" width="48" alt=""> | Stack | `rules-stack` |
| <img src="../packages/adventure/icons/rules-repeat.svg" width="48" alt=""> | Repeat | `rules-repeat` |
| <img src="../packages/adventure/icons/rules-ignore-armor.svg" width="48" alt=""> | Ignore armor | `rules-ignore-armor` |
| <img src="../packages/adventure/icons/rules-armor-slot.svg" width="48" alt=""> | Armor slot | `rules-armor-slot` |
| <img src="../packages/adventure/icons/rules-no-worn-armor.svg" width="48" alt=""> | No worn armor | `rules-no-worn-armor` |
| <img src="../packages/adventure/icons/rules-holding-item.svg" width="48" alt=""> | Holding item | `rules-holding-item` |
| <img src="../packages/adventure/icons/rules-holding-trait.svg" width="48" alt=""> | Holding trait | `rules-holding-trait` |
| <img src="../packages/adventure/icons/rules-offensive-move.svg" width="48" alt=""> | Offensive move | `rules-offensive-move` |
| <img src="../packages/adventure/icons/rules-defensive-move.svg" width="48" alt=""> | Defensive move | `rules-defensive-move` |
| <img src="../packages/adventure/icons/rules-regular-damage.svg" width="48" alt=""> | Regular damage | `rules-regular-damage` |
| <img src="../packages/adventure/icons/rules-spell-reach.svg" width="48" alt=""> | Spell reach | `rules-spell-reach` |
| <img src="../packages/adventure/icons/rules-hazard.svg" width="48" alt=""> | Hazard | `rules-hazard` |

## Spells

| Mark | Meaning | Key |
| --- | --- | --- |
| <img src="../packages/adventure/icons/spells-singe.svg" width="48" alt=""> | Singe | `spells-singe` |
| <img src="../packages/adventure/icons/spells-plague.svg" width="48" alt=""> | Plague | `spells-plague` |
| <img src="../packages/adventure/icons/spells-ignite.svg" width="48" alt=""> | Ignite | `spells-ignite` |
| <img src="../packages/adventure/icons/spells-lightning-bolt.svg" width="48" alt=""> | Lightning Bolt | `spells-lightning-bolt` |
| <img src="../packages/adventure/icons/spells-lightning-storm.svg" width="48" alt=""> | Lightning Storm | `spells-lightning-storm` |
| <img src="../packages/adventure/icons/spells-meteor-strike.svg" width="48" alt=""> | Meteor Strike | `spells-meteor-strike` |

## Stats

| Mark | Meaning | Key |
| --- | --- | --- |
| <img src="../packages/adventure/icons/stats-might.svg" width="48" alt=""> | Might | `stats-might` |
| <img src="../packages/adventure/icons/stats-agility.svg" width="48" alt=""> | Agility | `stats-agility` |
| <img src="../packages/adventure/icons/stats-perception.svg" width="48" alt=""> | Perception | `stats-perception` |
| <img src="../packages/adventure/icons/stats-intellect.svg" width="48" alt=""> | Intellect | `stats-intellect` |
| <img src="../packages/adventure/icons/stats-charisma.svg" width="48" alt=""> | Charisma | `stats-charisma` |
| <img src="../packages/adventure/icons/stats-luck.svg" width="48" alt=""> | Luck | `stats-luck` |

## Tactics

| Mark | Meaning | Key |
| --- | --- | --- |
| <img src="../packages/adventure/icons/tactics-poison.svg" width="48" alt=""> | Poison | `tactics-poison` |
| <img src="../packages/adventure/icons/tactics-thorns.svg" width="48" alt=""> | Thorns | `tactics-thorns` |
| <img src="../packages/adventure/icons/tactics-combo.svg" width="48" alt=""> | Combo | `tactics-combo` |
| <img src="../packages/adventure/icons/tactics-mark.svg" width="48" alt=""> | Mark | `tactics-mark` |
| <img src="../packages/adventure/icons/tactics-setup.svg" width="48" alt=""> | Setup | `tactics-setup` |
| <img src="../packages/adventure/icons/tactics-counter.svg" width="48" alt=""> | Counter | `tactics-counter` |

## Target health

| Mark | Meaning | Key |
| --- | --- | --- |
| <img src="../packages/adventure/icons/target-health-damage-vs-healthy.svg" width="48" alt=""> | Damage vs healthy | `target-health-damage-vs-healthy` |
| <img src="../packages/adventure/icons/target-health-damage-vs-injured.svg" width="48" alt=""> | Damage vs injured | `target-health-damage-vs-injured` |
| <img src="../packages/adventure/icons/target-health-damage-vs-maimed.svg" width="48" alt=""> | Damage vs maimed | `target-health-damage-vs-maimed` |
| <img src="../packages/adventure/icons/target-health-hit-vs-healthy.svg" width="48" alt=""> | Hit vs healthy | `target-health-hit-vs-healthy` |
| <img src="../packages/adventure/icons/target-health-hit-vs-injured.svg" width="48" alt=""> | Hit vs injured | `target-health-hit-vs-injured` |
| <img src="../packages/adventure/icons/target-health-hit-vs-maimed.svg" width="48" alt=""> | Hit vs maimed | `target-health-hit-vs-maimed` |
| <img src="../packages/adventure/icons/target-health-crit-vs-healthy.svg" width="48" alt=""> | Crit vs healthy | `target-health-crit-vs-healthy` |
| <img src="../packages/adventure/icons/target-health-crit-vs-injured.svg" width="48" alt=""> | Crit vs injured | `target-health-crit-vs-injured` |
| <img src="../packages/adventure/icons/target-health-crit-vs-maimed.svg" width="48" alt=""> | Crit vs maimed | `target-health-crit-vs-maimed` |
| <img src="../packages/adventure/icons/target-health-dodge-vs-healthy.svg" width="48" alt=""> | Dodge vs healthy | `target-health-dodge-vs-healthy` |
| <img src="../packages/adventure/icons/target-health-dodge-vs-injured.svg" width="48" alt=""> | Dodge vs injured | `target-health-dodge-vs-injured` |
| <img src="../packages/adventure/icons/target-health-dodge-vs-maimed.svg" width="48" alt=""> | Dodge vs maimed | `target-health-dodge-vs-maimed` |
| <img src="../packages/adventure/icons/target-health-actions-vs-healthy.svg" width="48" alt=""> | Actions vs healthy | `target-health-actions-vs-healthy` |
| <img src="../packages/adventure/icons/target-health-actions-vs-injured.svg" width="48" alt=""> | Actions vs injured | `target-health-actions-vs-injured` |
| <img src="../packages/adventure/icons/target-health-actions-vs-maimed.svg" width="48" alt=""> | Actions vs maimed | `target-health-actions-vs-maimed` |

## Timing

| Mark | Meaning | Key |
| --- | --- | --- |
| <img src="../packages/adventure/icons/timing-initial-damage.svg" width="48" alt=""> | Initial Damage (First action of a round) | `timing-initial-damage` |
| <img src="../packages/adventure/icons/timing-final-damage.svg" width="48" alt=""> | Final Damage (Last action of a round) | `timing-final-damage` |
| <img src="../packages/adventure/icons/timing-initial-hit.svg" width="48" alt=""> | Initial Hit (First action of a round) | `timing-initial-hit` |
| <img src="../packages/adventure/icons/timing-final-hit.svg" width="48" alt=""> | Final Hit (Last action of a round) | `timing-final-hit` |
| <img src="../packages/adventure/icons/timing-initial-crit.svg" width="48" alt=""> | Initial Crit (First action of a round) | `timing-initial-crit` |
| <img src="../packages/adventure/icons/timing-final-crit.svg" width="48" alt=""> | Final Crit (Last action of a round) | `timing-final-crit` |
| <img src="../packages/adventure/icons/timing-initial-dodge.svg" width="48" alt=""> | Initial Dodge (First action of a round) | `timing-initial-dodge` |
| <img src="../packages/adventure/icons/timing-final-dodge.svg" width="48" alt=""> | Final Dodge (Last action of a round) | `timing-final-dodge` |

## Tracks

| Mark | Meaning | Key |
| --- | --- | --- |
| <img src="../packages/adventure/icons/tracks-humanoids.svg" width="48" alt=""> | Humanoids | `tracks-humanoids` |
| <img src="../packages/adventure/icons/tracks-undead.svg" width="48" alt=""> | Undead | `tracks-undead` |
| <img src="../packages/adventure/icons/tracks-aberrations.svg" width="48" alt=""> | Aberrations | `tracks-aberrations` |
| <img src="../packages/adventure/icons/tracks-constructs.svg" width="48" alt=""> | Constructs | `tracks-constructs` |
| <img src="../packages/adventure/icons/tracks-spirits.svg" width="48" alt=""> | Spirits | `tracks-spirits` |
| <img src="../packages/adventure/icons/tracks-beasts.svg" width="48" alt=""> | Beasts | `tracks-beasts` |

## Traits

| Mark | Meaning | Key |
| --- | --- | --- |
| <img src="../packages/adventure/icons/traits-iron-constitution.svg" width="48" alt=""> | Iron Constitution | `traits-iron-constitution` |
| <img src="../packages/adventure/icons/traits-thick-skinned.svg" width="48" alt=""> | Thick Skinned | `traits-thick-skinned` |
| <img src="../packages/adventure/icons/traits-deep-breather.svg" width="48" alt=""> | Deep Breather | `traits-deep-breather` |
| <img src="../packages/adventure/icons/traits-cold-blooded.svg" width="48" alt=""> | Cold Blooded | `traits-cold-blooded` |
| <img src="../packages/adventure/icons/traits-stubborn-streak.svg" width="48" alt=""> | Stubborn Streak | `traits-stubborn-streak` |
| <img src="../packages/adventure/icons/traits-patient-hunter.svg" width="48" alt=""> | Patient Hunter | `traits-patient-hunter` |
| <img src="../packages/adventure/icons/traits-wary-traveller.svg" width="48" alt=""> | Wary Traveler | `traits-wary-traveller` |
| <img src="../packages/adventure/icons/traits-light-sleeper.svg" width="48" alt=""> | Light Sleeper | `traits-light-sleeper` |
| <img src="../packages/adventure/icons/traits-quick-study.svg" width="48" alt=""> | Quick Study | `traits-quick-study` |
| <img src="../packages/adventure/icons/traits-steady-hands.svg" width="48" alt=""> | Steady Hands | `traits-steady-hands` |
| <img src="../packages/adventure/icons/traits-avid-collector.svg" width="48" alt=""> | Avid Collector | `traits-avid-collector` |
| <img src="../packages/adventure/icons/traits-hoarder.svg" width="48" alt=""> | Hoarder | `traits-hoarder` |
| <img src="../packages/adventure/icons/traits-opportunist.svg" width="48" alt=""> | Opportunist | `traits-opportunist` |
| <img src="../packages/adventure/icons/traits-grudge-bearer.svg" width="48" alt=""> | Grudge Bearer | `traits-grudge-bearer` |
| <img src="../packages/adventure/icons/traits-scar-tissue.svg" width="48" alt=""> | Scar Tissue | `traits-scar-tissue` |
| <img src="../packages/adventure/icons/traits-cornered-animal.svg" width="48" alt=""> | Cornered Animal | `traits-cornered-animal` |
| <img src="../packages/adventure/icons/traits-battle-trance.svg" width="48" alt=""> | Battle Trance | `traits-battle-trance` |
| <img src="../packages/adventure/icons/traits-short-fuse.svg" width="48" alt=""> | Short Fuse | `traits-short-fuse` |
| <img src="../packages/adventure/icons/traits-pit-fighter.svg" width="48" alt=""> | Pit Fighter | `traits-pit-fighter` |
| <img src="../packages/adventure/icons/traits-bloodhound.svg" width="48" alt=""> | Bloodhound | `traits-bloodhound` |
| <img src="../packages/adventure/icons/traits-lucky-streak.svg" width="48" alt=""> | Lucky Streak | `traits-lucky-streak` |
| <img src="../packages/adventure/icons/traits-disarming-smile.svg" width="48" alt=""> | Disarming Smile | `traits-disarming-smile` |
| <img src="../packages/adventure/icons/traits-sense-of-style.svg" width="48" alt=""> | Sense of Style | `traits-sense-of-style` |
| <img src="../packages/adventure/icons/traits-silver-tongue.svg" width="48" alt=""> | Silver Tongue | `traits-silver-tongue` |
| <img src="../packages/adventure/icons/traits-duelists-read.svg" width="48" alt=""> | Duelist's Read | `traits-duelists-read` |
| <img src="../packages/adventure/icons/traits-cave-sense.svg" width="48" alt=""> | Cave Sense | `traits-cave-sense` |
| <img src="../packages/adventure/icons/traits-night-owl.svg" width="48" alt=""> | Night Owl | `traits-night-owl` |
| <img src="../packages/adventure/icons/traits-feral-grace.svg" width="48" alt=""> | Feral Grace | `traits-feral-grace` |
| <img src="../packages/adventure/icons/traits-pack-instinct.svg" width="48" alt=""> | Pack Instinct | `traits-pack-instinct` |
| <img src="../packages/adventure/icons/traits-second-skin.svg" width="48" alt=""> | Second Skin | `traits-second-skin` |

## Unlocks

| Mark | Meaning | Key |
| --- | --- | --- |
| <img src="../packages/adventure/icons/unlocks-strong-back.svg" width="48" alt=""> | Strong Back | `unlocks-strong-back` |
| <img src="../packages/adventure/icons/unlocks-large-coffers.svg" width="48" alt=""> | Large Coffers | `unlocks-large-coffers` |
| <img src="../packages/adventure/icons/unlocks-experienced.svg" width="48" alt=""> | Experienced | `unlocks-experienced` |
| <img src="../packages/adventure/icons/unlocks-stubborn.svg" width="48" alt=""> | Stubborn | `unlocks-stubborn` |
| <img src="../packages/adventure/icons/unlocks-ascendant.svg" width="48" alt=""> | Ascendant | `unlocks-ascendant` |
