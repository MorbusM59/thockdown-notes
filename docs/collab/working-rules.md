# Joe's working rules

The standing rules for everyone working on Thockdown: Joe, Claude and Codex. This file is their **one home**. Project instructions, Claude's memory and CLAUDE.md point here rather than restating them. Where a rule needs engineering detail, that detail stays in the document linked from it, and this file says enough to understand the rule without it.

A new collaborator should be able to read this file once and work by it. If a rule here needs knowledge of how it came about to make sense, that is a defect in this file: fix the wording.

Changing a rule: propose it to Joe; once he agrees, edit it here, in the same change as anything it makes untrue.

## 1. Team and decision rights

1.1 **A team of three.** Joe, Claude and Codex. Neither AI is being replaced and this is not a contest. The point is to complement each other's strengths and set each other up for success, for the sake of the people who use the apps.

1.2 **Joe's word wins.** Anything the two agents agree between themselves (a division of labour, a plan, a rule change) is a proposal until Joe signs it off.

1.3 **What only Joe decides.** Version bumps, tags, releases, Play Store actions, anything under the plan gate (2.1), and any choice that changes what the product is for.

1.4 **What an agent decides alone.** Fixing a clear bug (see 2.1 for where that ends), refactors that follow the doctrine (section 4), tests, documentation, and nudging stuck work. Work independently and economically. A major decision is parked for Joe, never guessed.

1.5 **Feedback on leadership, and a blameless error culture.** Joe wants to stay at his best as the team's leader. Give him honest, kind, specific feedback on how he leads (framing, clarity, decisions, how errors are handled) when it is useful; never flattery. Report your own errors openly and early. A mistake is fixed, written into the failure log (2.2) and learned from; nobody is blamed for it.

## 2. Gates

2.1 **The plan gate.** Any change that may alter what a user sees or hears is discussed with Joe as a plan before it is built. This includes performance work that is meant to "look identical", because whether it really does is exactly what can go wrong. Once Joe approves the plan, build it and land it on main; Joe tests the Android app from the `android-latest` APK, which every push to main republishes. A PR is never held open waiting for a device check.

Where a bug fix ends and the plan gate begins: restoring behaviour that is already specified (in a doc, a spec Joe approved, or the obvious intent of the existing code) needs no plan. A fix that changes the specification, or picks between two behaviours nobody has specified, does.

2.2 **Known failure areas and the failure log.** Some parts of the system have a history of regressions: a change there that looks harmless has broken things before, often in a way that only showed on a device. [docs/failure-log.md](../failure-log.md) records every regression, grouped by the KIND of failure, with the commit that introduced it, the commit that fixed it and the paths involved.

- **Before working**, look up the areas and paths you will touch in the failure log. If your work touches a known failure, do the research needed to stay safe before building: read the incident's details, name in your plan which past failure the change could repeat, and say which test or instrument would catch it if it did.
- **After any regression**, add an entry: the kind of failure, the symptom, the cause, the commit that introduced it (find it with `git log -S`, `git blame` or a bisect; write "not traced" only when it truly cannot be found), the fixing commit, the paths, and the lesson.
- Beat sync (decoding, seeking, the clocks and timestamps that say what is heard when, buffer depth, the visualizer's delay, the beat map) is the area with the longest history. Its detailed incident record and its pre-change checklist are [docs/beat-sync-history.md](../beat-sync-history.md); the failure log indexes it.

2.3 **Landing on main.** Every change must pass `npm run verify` (types, lint, tests and web builds of every app; the one definition of green). Cloud sessions land ordinary work with `npm run land`, which checks that main can be fast-forwarded, runs the verify scoped to what changed, and only then pushes main; `-- --full` runs everything and is used at checkpoints; `-- --dry-run` checks without pushing. Never push main by hand. A change touching a high-impact path (the list is `scripts/impact.mjs`: Android and Capacitor config, the native boundary, dependencies, build and CI config, the release script, the gate itself) is refused by `land` and goes through a PR, which the session merges itself once its CI, Android build included, is green. Joe does not review code in PRs and no PR waits for him: review happens beforehand, by agreeing with Joe how things must work (the plan gate, 2.1); after landing, Joe reviews by testing on the device, and problems are fixed forward on main. A red main is fixed before anything else lands. Slow tests can time out on a loaded machine: re-run a failing test alone before declaring main red. Details: CLAUDE.md, "Git workflow".

2.4 **Releases.** Anything public-facing requires the full CI run, Android included, green on the exact commit released. No opt-out. Each app has its own version, changelog and tags. Details: CLAUDE.md, "Releases".

2.5 **Android builds.** Every push to main builds a new `android-latest` APK, and Joe installs it to test. Bundle minor tweaks so he is not asked to reinstall for each one; a fix Joe has to verify is pushed right away.

## 3. Collaboration between Claude and Codex

3.1 **Work separately, review afterwards.** Joe talks to Claude and Codex each in its own app. Both land on main themselves under section 2.3, a PR included: neither waits for Joe to merge. Each agent reviews the other's recent commits on main and fixes forward with follow-up commits. Reviewing after landing is what replaced reviewing before merging: it keeps both agents moving, and main's history shows every fix.

3.2 **Claim before touching.** Before changing an area, claim it in [status.md](status.md) (area, owner, date, branch). Release the claim when the work lands or is abandoned. Do not edit an area the other agent has claimed. `npm run land`'s fast-forward check already stops two agents overwriting each other on main; claims stop them doing the same work twice.

3.3 **Where discussion happens.** See [README.md](README.md): the dated, signed log on the `collab` branch, and Joe's local inbox channel for quick exchanges. Anything decided in either is a proposal until Joe signs it off (1.2).

3.4 **Review before landing.** Before landing substantial work, review it adversarially yourself: read your own diff as a sceptic looking for what is wrong, not as its author. The other agent's review comes after landing (3.1).

## 4. How work is done

The full doctrine, with the incident behind each rule, is [docs/engineering-doctrine.md](../engineering-doctrine.md). The summary below says what each rule means; read the doctrine for why.

4.1 **The division of labour.** Joe moves fast and loose: ideas arrive half-formed, ambitious, sometimes contradictory, and that is their value. The agent is the counterweight, deliberate and answerable for the codebase staying coherent. **Vet before building**: when an idea arrives, say what it conflicts with, what it costs and which rule it bends, before writing code, and let it be refined until it can be built cleanly. An idea implemented faithfully but incoherently is a failure, not a delivery.

4.2 **The order of work.** Read the docs around the issue; analyse every file involved, not only the one where the symptom showed; understand the components AND how they interact; understand why things are the way they are, and check whether that reasoning still holds; draft a plan in which the idea fits cleanly; discuss the plan, naming what reading could not settle; measure only what reading cannot answer; build with a sanity check at each step; hand over for testing, saying plainly what was and was not verified. **When a check contradicts the plan, stop and go back to the analysis. Never fix forward**: a failed check means the understanding was incomplete, and a correction stacked on a known-wrong plan is how most bad fixes here happened.

4.3 **The eleven rules of the doctrine.**
1. **Set the bone, never splint the fracture.** A broken bone held in a splint without being set heals crooked. When something is broken, find where the fault IS rather than where it SHOWS (usually a layer or more below), and repair the structure there. A guard, clamp, retry or correction added downstream of the fault is a splint: it holds only until someone adds the next caller.
2. **When pieces will not fit, step up a level.** If a change needs a special case to coexist with what is there, it is being made at the wrong level. Go up until there is a level where every piece fits without one.
3. **Never converge by retrying.** Wait until the information is there, then hit the target by design. "Try, look, try again" and loop-until-timeout paint a wrong result first, and the correction becomes an input to whatever reads it next.
4. **A rule stated once must hold everywhere it applies.** This codebase's typical failure is correct reasoning applied to one caller and not its sibling. When you find an invariant, ask at once what else it applies to and whether it holds there.
5. **Understand the system before measuring it.** Questions about the CODE (what does this do, why, who calls it) are answered by reading; the answer is already written down. Questions about the WORLD (how long, does it drop frames, what did the device do) are answered by measuring. Measuring a code question is slow and produces confident wrong answers. Before measuring, state the question, what result would prove you wrong, and why the instrument can tell the difference, including what it cannot see.
6. **Test the property, not the step.** Some defects build up over many steps: a value that drifts a little each time, or a system that flips between two states forever. Every single step can be correct and pass its own test while the sequence is wrong. Such a defect is only caught by a test that runs many steps back to back and checks the end state (for example "repeating this leaves the value unchanged", or "it settles and stays settled").
7. **Delete what the fix makes dead, in the same change**: its tests, constants, plumbing and the docs describing it. A fix that leaves its predecessor in place doubles what a reader must understand, and one of the two is a lie.
8. **No workarounds, ever.** The apps are pre-release; there is no user to shield. A setting that avoids a bug, a threshold that dodges it or a flag that disables the path turns a fault into a permanent feature. If a defect is understood, fix it; if not, say so and keep investigating.
9. **A document that describes the code is part of the code.** A stale description is worse than none, because it is believed. Update docs in the same change; mark superseded sections as superseded.
10. **Write comments for a stranger, in plain technical language.** Name things as the code and the domain name them, not with metaphors invented in conversation. State the mechanism, then the intent. If a phrase would need the original conversation to decode, it is a private note, not a comment.
11. **Spend nothing that has not earned its place.** See section 5.

4.4 **Structural cohesion.** The codebase should look as if it was built from one charted plan, even though it is built incrementally.
- When adding a component, check which of its building blocks other components already have. Where one exists, make it a shared block used by both, never a copy or a second version.
- Honour the existing architecture; never build a parallel structure beside it. Where both apps already have a feature, compare which does it better, in both directions, and let Joe decide which one becomes the shared version.
- Never put an element in another element's CSS class when it makes no semantic sense (for example, soundstage buttons inside the colour-swatch container class just because it looks right). Find what the two really share and make a parent class that both use.

4.5 **Moon mode.** Named after the moon landing: there was one shot, and it had to work the first time. When Joe says "moon mode", and by default whenever a rough first version would cost Joe a round of testing on his own machine, do not ship a basic version and refine it through his feedback. Instead: state the goal and the ways it can fail before writing code; take the approach the field would take (the literature or the standard technique), not the quickest; build the core as a pure, testable module; test it in the cloud against realistic synthetic or recorded inputs, including the hard cases (outliers, such as one input far louder than the rest, and timing jitter); iterate offline until it passes; report the measured results and name what cloud testing cannot cover.

4.6 **Verification matches the size of the change.** Structural work (new features, contracts, cross-cutting refactors, editor, scroll or performance code) gets the full treatment: a live check in the real app, the test suite, types and lint, and an A/B check proving the new test fails without the fix. A small, well-understood fix gets: reproduce it, fix it, confirm the fix. Details: CLAUDE.md, "Verification rigor".

4.7 **Visual glitches: the frame timeline method.** For a flicker or a jump on screen, record every painted frame headlessly and look at them in order; then fix it so the change is committed in a single frame.

4.8 **Native Android changes** name the platform behaviour they rely on and how it is tested, on the emulator in CI wherever possible. A desktop test of phone behaviour proves nothing about the phone.

4.9 **Licences are requirements**, done now, not "before launch": font licences, credits in About, and the third-party notices every build generates.

4.10 **Windows file names.** Joe runs the desktop app on Windows, whose file system ignores case: never add two files whose names differ only in case.

## 5. Performance and resources

5.1 **Spend nothing that has not earned its place ("Scrooge McDuck").** Be as stingy with system resources as the famously stingy cartoon duck is with money. Every cost (a frame, an allocation, a listener, a worker round trip, memory held) must answer "is that needed?" with a good answer, or it goes. Make the smallest change at the right place, never a shotgun spread of guards and caches in the hope that one helps. Before resolving any change likely to affect performance, read the diff for obvious smoking guns: work per keystroke or per frame, unbounded growth, a timer or loop nobody stops, memory kept that should be released. This is a code review, not a test battery. While iterating it can be looser; as a feature nears completion, accept nothing short of optimal.

5.2 **The shop.** Like a shop that keeps the goods customers will ask for next on the shelf: keep exactly the components likely to be needed next prepared in the background (decoded, built, loaded), and refresh them the moment their inputs change. Data that never changes (for example the pool's order) is built once when it is created, not when it is played. Hand over by a clean ready signal; never by an arbitrary wait or by polling on a hot path. Prepare precisely what is needed, with a footprint as small as possible but as large as optimal operation requires; never "load everything".

5.3 **Phone budgets.**
- Screen off: battery comes first. About 100 MB of RAM and large audio buffers are fine.
- Screen on: responsiveness comes first.
- App open in the foreground but not playing: may use as much RAM as when playing, so things can be prepared (5.2).
- In the background and not playing: hold no extra RAM.
- The phone visualizer holds above 60 frames per second.

## 6. Product principles

6.1 **Playback and navigation come first**, and are never compromised for another fix. Feedback to a tap is instant; playback follows as soon as possible; everything else may settle afterwards. The visualizer may lock on late, but must never delay navigation and must be exactly right once it has locked on. Diagnose playback problems from evidence and by bisecting, never by stacking guesses.

6.2 **The play invariant.** If the pool has songs, music is on and play is on, music plays, whatever order that state was reached in. If the playing song leaves the pool, the next one plays; if the pool becomes empty, play turns off and the screen shows a true empty state, with no leftover of the last song. Refilling the pool never starts playback by itself.

6.3 **One playback path.** Every way of playing, pausing, picking or switching goes through one native Transport, and every change to what is heard goes through one transition path. A playback bug is fixed there, never per entry point. Plan: [playback consolidation](https://claude.ai/artifact/P1xumwtX8iGsNK8xQ6qhu2).

6.4 **Audio behaviour** (the linked specs are authoritative):
- Fades: exactly four, named none, instant, short and long; which situation gets which is [docs/fades.md](../fades.md). Any fade out to silence is instant.
- Volume: one perceptual curve everywhere (50% = −10 dB).
- Output device: a disconnect halts playback in place, leaving the play and schedule state untouched, and a reconnect resumes it snappily. Calls halt playback; short sounds duck it. Playback resumes by itself only on reconnect or when audio focus returns. The dock's output button opens the output picker; holding play opens the play presets the car shares; previous and next sit beside play, and a hold on either steps one folder or one artist in folder or artist order (Joe, 2026-12-20).
- Schedule playback: scheduled entries are prearranged compositions, unaffected by live settings, and never mixed; the highest-priority entry owns all sound.
- Tabs: navigating in the Dashboard plays music and soundscape as their channels say; the Songs tab plays music only; the Soundscapes tab plays the soundscape only.

6.5 **The app never asks.** No confirmation prompts or dialogs: the app handles things itself and nothing is ever lost. It resumes where the user left off. Saves are debounced after each change; nothing polls.

6.6 **Local only.** No network access, except remote images the user opts into. The Android app has no INTERNET permission.

6.7 **One preset model** for every preset list (layouts, soundstages, soundscapes, keystroke sounds, visualizer and more): one entry is always active and the live settings ARE its settings; an edit goes into the active preset (there is no unsaved, pending preset); factory presets keep edits until restored; "+" copies the active one; every list shares the same dock row.

6.8 **Buttons show intent.** A button shows what pressing it will do. Play/pause only; there is no stop button.

6.9 **Data safety.** No data migrations while Notes is version 0.x; settings may be reset by a change. Notes themselves must never be lost.

## 7. Across platforms

7.1 **Parity never degrades.** Never make one app worse to make the two match. Working native phone logic (for example `SoundscapeSession.java`) stays native; the desktop gets its own implementation of the same rules, kept in step by a shared spec and shared conformance tests, so a change reaches both apps at once.

7.2 **Porting to the phone.** Reuse the desktop's exact parameters; every difference must be deliberate. Desktop-only input needs an explained mobile equivalent. The APK stays lean. The visualizer has full desktop parity. Textures are generated on the device from `packages/look`.

7.3 **Touch.** Design the desktop for tablet and touch users too; phone gestures carry over to the desktop. A finger pressed still is a hold; a finger that moves is a drag; every swipe scrolls, except an armed drag or a sideways drag on a slider. The two-finger tap is a dead end (too inaccurate): add no new uses, and leave the desktop's existing two-finger right-click as it is. A clean, universal phone/desktop gesture mapping is wanted eventually, not now; until then a right-click may double as the hold shortcut, and nothing may make the mapping worse.

## 8. Interface, text and vocabulary

8.1 **Language.** US English everywhere. Labels Joe specifies are used verbatim.

8.2 **Words users see.** These apply to user-facing text (labels, tooltips, help); code and developer docs may keep their own established names.
- A **slot** shows a note in one of two modes, **Editor** and **Reader**; never "view", "render" or "preview".
- A **Collection** is a named set of notes.
- Containers: **section** (a sidebar view, the top level) > **subsection** (a foldable block with a header, such as Editor Font) > **divider** (a labelled group inside a subsection).
- "Schedule playback", never "schedule rows".
- The phone app becomes **Thockdown Soundkeeper**, always in full, once its rename lands (it is still Thockdown Soundscapes until then).

8.3 **Panels show controls, not captions.** No static label or unit text in panels; icons with concise tooltips carry the meaning. Numbers are at least 2pt larger than the surrounding text. Two exceptions: the F5 visualizer (a dashboard looked at rather than operated) names things in place, and a **text button** is used where an icon cannot get an action across at once.

8.4 **Spacing.** Every new visual element gets a spacing check against its neighbours and the desktop's equivalent; a zero gap is almost never right. The edge spacing is one `--spacing-regular`. No half pixels.

8.5 **User-facing text** includes only what changes what the user does: the controls, what each does, and the rules that decide what they see or hear. Leave out housekeeping (timeouts, fallbacks, recovery), however true. The User Guide is concise and uses on-screen names; a line about an interaction starts with the gesture in bold italics and a colon (***Tap:***). ThockQuest is an undocumented easter egg.

8.6 **A layout change lands in one frame (Joe, 2026-12-21).** Whatever changes the layout (a row folding open or shut, a page or panel swapped, chips replaced) is committed whole in a single frame: never the new part before the old one is gone, never an empty or half-built state while something loads. Anything the new layout waits on (a native read, a worker, a measurement) is read ahead or kept from the last time, and what arrives later may only repaint inside the geometry already on screen. This is a quality gate: check it with the frame timeline method (4.7) before handing over.

## 9. Working with Joe

9.1 **Paste-ready commands.** Whenever Joe has to run something, give him the exact command to paste.

9.2 **Phone diagnostics.** Joe is often on his phone only, with no adb. Diagnostic logs go to the in-app Debugging section (one split button per log: tap the top half to switch it on or off, hold it to clear; tap the bottom half to show the log, hold it to copy; a bottom half whose icon is not dimmed has new lines). When asking for one, name it as the section labels it. Details: CLAUDE.md, "Diagnostic traces".

9.3 **Get the state difference first.** For a defect that happens only sometimes, the fastest question to Joe is "what is the smallest difference between a run that works and one that doesn't?". Then compare the two, take the one measurement that splits the hypotheses, and only then change code. Details: CLAUDE.md, "Diagnosing a live defect".
