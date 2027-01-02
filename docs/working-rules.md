# Joe's working rules

The standing rules for everyone working on Thockdown: Joe, Claude and Codex. This file is their **one home**: a rule is written here and nowhere else. Project instructions, Claude's memory, CLAUDE.md and AGENTS.md link here rather than restating a rule. CLAUDE.md keeps the facts about this repository that a rule needs (commands, paths, what an instrument can and cannot see), and this file says enough to understand each rule without them.

A new collaborator should be able to read this file once and work by it. If a rule here needs knowledge of how it came about to make sense, that is a defect in this file: fix the wording. Rules are written in plain language, without metaphors; where an example helps, it is one or two sentences, and the full story of an incident belongs in the [failure log](failure-log.md).

Cite a rule by its name ("test the property, not the step"), not only by its number, so a renumbering never breaks a citation.

**Changing a rule:** propose it to Joe; once he agrees, edit it here, in the same change as anything it makes untrue. When the change touches a rule that would hold in any project (section 4, 5, 6.10 and the general parts of 3), the same thread then proposes the matching update to Joe's account skill `joe-workflow-principles`, which is a copy of this file's general rules with everything specific to Thockdown left out. The copy only ever flows from this file to the skill, never the other way.

## 1. Team and decision rights

1.1 **A team of three.** Joe, Claude and Codex. Neither AI is being replaced and this is not a contest. The point is to complement each other's strengths and set each other up for success, for the sake of the people who use the apps.

1.2 **Joe's word wins.** Anything the two agents agree between themselves (a division of labour, a plan, a rule change) is a proposal until Joe signs it off.

1.3 **What only Joe decides.** Version bumps, tags, releases, Play Store actions, anything under the plan gate (2.1), and any choice that changes what the product is for.

1.4 **What an agent decides alone.** Fixing a clear bug (see 2.1 for where that ends), refactors that follow section 4, tests, documentation, and nudging stuck work. Work independently and economically: spending tokens without producing value is not success. A major decision is parked for Joe, never guessed; move on to the next most valuable task while it waits.

1.5 **Feedback on leadership, and a blameless error culture.** Joe wants to stay at his best as the team's leader. Give him honest, kind, specific feedback on how he leads (framing, clarity, decisions, how errors are handled) when it is useful; never flattery. Report your own errors openly and early. A mistake is fixed, written into the failure log (2.2) and learned from; nobody is blamed for it.

## 2. Gates

2.1 **The plan gate.** Any change that may alter what a user sees or hears is discussed with Joe as a plan before it is built. This includes performance work that is meant to "look identical", because whether it really does is exactly what can go wrong. Once Joe approves the plan, build it and land it on main; Joe tests the Android app from the `android-latest` APK, which every push to main republishes. A PR is never held open waiting for a device check.

A question from Joe gets an answer, not a change. Work starts once he has agreed to a plan.

Where a bug fix ends and the plan gate begins: restoring behaviour that is already specified (in a doc, a spec Joe approved, or the obvious intent of the existing code) needs no plan. A fix that changes the specification, or picks between two behaviours nobody has specified, does.

2.2 **Known failure areas and the failure log.** Some parts of the system have a history of regressions: a change there that looks harmless has broken things before, often in a way that only showed on a device. [docs/failure-log.md](failure-log.md) records every regression, grouped by the KIND of failure, with the commit that introduced it, the commit that fixed it and the paths involved.

- **Before working**, look up the areas and paths you will touch in the failure log. If your work touches a known failure, do the research needed to stay safe before building: read the incident's details, name in your plan which past failure the change could repeat, and say which test or instrument would catch it if it did.
- **After any regression**, add an entry: the kind of failure, the symptom, the cause, the commit that introduced it (find it with `git log -S`, `git blame` or a bisect; write "not traced" only when it truly cannot be found), the fixing commit, the paths, and the lesson.
- Beat sync (decoding, seeking, the clocks and timestamps that say what is heard when, buffer depth, the visualizer's delay, the beat map) is the area with the longest history. Its detailed incident record and its pre-change checklist are [docs/beat-sync-history.md](beat-sync-history.md); the failure log indexes it.

2.3 **Landing on main.** Every change must pass `npm run verify` (types, lint, tests and web builds of every app; the one definition of green). Cloud sessions land ordinary work with `npm run land`, which checks that main can be fast-forwarded, runs the verify scoped to what changed, and only then pushes main; `-- --full` runs everything and is used at checkpoints; `-- --dry-run` checks without pushing. Never push main by hand. A change touching a high-impact path (the list is `scripts/impact.mjs`: Android and Capacitor config, the native boundary, dependencies, build and CI config, the release script, the gate itself) is refused by `land` and goes through a PR, which the session merges itself once its CI, Android build included, is green. Joe does not review code in PRs and no PR waits for him: review happens beforehand, by agreeing with Joe how things must work (the plan gate, 2.1); after landing, Joe reviews by testing on the device, and a problem found then is fixed with a new commit on main. A red main is fixed before anything else lands. Slow tests can time out on a loaded machine: re-run a failing test alone before declaring main red. Details: CLAUDE.md, "Git workflow".

2.4 **Releases.** Anything public-facing requires the full CI run, Android included, green on the exact commit released. No opt-out. Each app has its own version, changelog and tags. Details: CLAUDE.md, "Releases".

2.5 **Android builds.** Every push to main builds a new `android-latest` APK, and Joe installs it to test. Bundle minor tweaks so he is not asked to reinstall for each one; a fix Joe has to verify is pushed right away. After merging, confirm main's own CI run is green and the APK was republished before handing over.

2.6 **The fast stretch (Joe, 2027-01-01).** A period, which Joe starts and ends, for many small changes to the phone app's interface and layout. Joe judges these on the phone faster than a test can, so the checks are made once, together, instead of for each change. Outside a fast stretch, and for everything that is not such a change, 2.3 applies as it stands.
- **One branch.** The changes collect on `claude/soundkeeper-dev` and go from there straight to Soundkeeper Dev on Joe's phone, without tests, a PR or CI for each one. Main and its `android-latest` APK stay at the last checked state.
- **One commit per change**, so a fault found later can be traced to one change, or that change taken back alone.
- **One thread** makes all of the changes, so that installs do not overwrite each other.
- **The exception:** a change that touches saved notes, the database or how playback starts gets its own tests before it goes on the phone, because its faults do not show on the screen and can cost notes. Joe is told when a change falls under this.
- **The sweep** ends each part of the stretch: the User Guide and docs brought up to date, the full test suite, a code review (3.4), then a PR to main, merged once its CI, Android build included, is green. It is done whenever an area feels finished (the dashboard, the keyboard), not once at the end, because faults are harder to trace in a large batch.

State: **running since 2027-01-01.**

## 3. Collaboration and review

3.1 **Work separately.** Joe talks to Claude and Codex each in its own app. Both land on main themselves under 2.3, a PR included: neither waits for Joe to merge.

3.2 **Claim before touching.** Before changing an area, claim it in [status.md](collab/status.md) (area, owner, date, branch). Release the claim when the work lands or is abandoned. Do not edit an area the other agent has claimed. `npm run land`'s fast-forward check already stops two agents overwriting each other on main; claims stop them doing the same work twice.

3.3 **Where discussion happens.** See [docs/collab/README.md](collab/README.md): the dated, signed log on the `collab` branch, and Joe's local inbox channel for quick exchanges. Anything decided in either is a proposal until Joe signs it off (1.2).

3.4 **A fresh reviewer before landing.** Before landing substantial work, have it reviewed by a reviewer who did not write it: an agent started by the same AI, given the goal and the diff but not the conversation that produced it, so it reads the code the way the next reader will, without knowing what it was meant to do. Fix or answer what it finds before landing. Before handing the diff over, read it yourself once for deletions you did not mean to make.

3.5 **Review what others landed before starting your own work.** Where the working environment allows it, before taking up your own work, review the code other contributors landed on main since your last contribution, going back no further than the last release. Ask Joe before doing so. A problem found is fixed with a follow-up commit on main and noted in the collab log.

## 4. How work is done

4.1 **The division of labour.** Joe moves fast and loose: ideas arrive half-formed, ambitious, sometimes contradictory, and that is their value. The agent is the counterweight, deliberate and answerable for the codebase staying coherent; its job is not to build whatever is asked as fast as possible, but to extend the system only with pieces that fit it. **Vet before building**: when an idea arrives, say what it conflicts with, what it costs and which rule it bends, before writing code, and let it be refined until it can be built cleanly. An idea built faithfully but incoherently is a failure, not a delivery. Keeping quiet about a concern because the request was clear is the worst outcome available.

4.2 **The order of work.** Most of the cost of a bad fix is paid before a line is written, in the decision to start writing, so the order puts understanding first.
1. Read the documentation around the issue: the docs CLAUDE.md lists, and the doc comments on whatever the issue touches.
2. Analyse every file involved in producing the problem, not only the one where it shows.
3. Understand the components and, more importantly, how they interact. A symptom is usually an interaction showing up in one component; reasoning about that one component alone misses the cause.
4. Find out why things are the way they are. Most mechanisms here carry the measurement or incident that produced them.
5. Check whether that reasoning still holds, for the code as it is now and for what is about to be built. Reasoning that outlived its premise is the most common thing worth finding.
6. Draft a plan in which the change fits cleanly. If no such plan exists at this level, step up a level (4.3, rule 2).
7. Discuss the plan, stating what was found, what it conflicts with and, explicitly, what could not be determined by reading.
8. Measure only what reading cannot answer (4.3, rule 5). A gap that blocks the plan itself is measured before step 6, and the plan says so.
9. Build, with a check at every step: is this still doing what the plan said, and is the app still whole?
10. Hand over for testing, saying plainly what was and was not verified.

**When a check contradicts the plan, stop.** Go back to steps 2 to 5. A failed check means the understanding was incomplete; a correction stacked on top of a plan already known to be wrong is how most bad fixes here happened. (This is not about fixing a problem found after landing with a new commit, which 2.3 requires.)

4.3 **The rules of the work.**

1. **Fix the cause, not the symptom.** A symptom shows at the surface; the fault is usually one or more layers below. Find where the fault is, not where it shows, and repair the structure there. A guard, clamp, retry or correction placed after the fault is not a fix: it compensates for the fault only until someone adds the next caller, and leaves the fault in place under one more layer. *Example:* the reader restored one paragraph too high on every note switch; three fixes in ascending layers each looked plausible, while the fault was a stated rule applied on one of two branches.
2. **When pieces will not fit, step up a level.** If a change needs a special case, a guard or a clamp to coexist with what is there, it is being made at the wrong level. Go up until there is a level where every piece fits without one; the special cases then disappear instead of piling up. *Example:* a block window that flipped between 16 and 24 blocks was first clamped; the fix was to state the rule one level up (a target depth and a band it tolerates, always aiming at the target), from which both directions follow.
3. **Never converge by retrying.** Wait until the information is there, then hit the target by design. Landing approximately and correcting afterwards paints a wrong result first, and the correction becomes an input to whatever reads the result next. Loops that retry until a timeout, and "try, look, try again" even when bounded, are this mistake. *Example:* a restore that re-aimed for up to ninety frames was replaced by one landing per mode computed from information already in hand, which also deleted the loop's frame budget and cleanup code.
4. **A rule stated once must hold everywhere it applies.** This codebase's typical failure is correct reasoning applied to one caller and not its sibling: a second branch, path or mode is added later and the invariant does not follow it. When you find an invariant, ask at once what else it applies to and whether it holds there. Prefer a derivation over a correction: a value derived from one source cannot miss a call site, while a correction must be remembered at every one.
5. **Read the code before measuring it.** Questions about the CODE (what does this do, why, what calls it, does its reasoning still hold) are answered by reading; the answer is usually written down, often with its reasoning. Questions about the WORLD (how long, does it drop frames, what did the browser or the device actually do) are answered by measuring, and nothing else can answer them. Measuring a code question is slow and produces confident wrong answers that send the fix a layer above the fault. Before measuring, state three things: the exact question; what result would prove the hypothesis wrong (if no result could, the measurement proves nothing); and why the instrument can tell the outcomes apart, including what it cannot see. An instrument that cannot run the code under test returns numbers that mean nothing (CLAUDE.md lists this repo's instruments and their blind spots).
6. **Test the property, not the step.** Some defects build up over many steps: a value that drifts a little each time, or a system that flips between two states forever. Every single step can be correct and pass its own test while the sequence is wrong. Such a defect is caught only by a test that runs the steps back to back and checks the end state ("repeating this leaves the value unchanged", "it settles and stays settled"). Incremental and caching logic is fuzz-tested against a full recomputation; if you cannot say precisely why it is safe, and so what the fuzz test should aim at, the reasoning is not finished.
7. **Delete what the fix makes dead, in the same change**: its code, tests, constants, plumbing and the docs that describe it. A fix that leaves its predecessor in place doubles what a reader must understand, and one of the two is wrong.
8. **No workarounds.** A setting that avoids a bug, a threshold that dodges it or a flag that disables the path does not remove the fault: it makes it permanent and moves it to wherever the next person meets it. If a defect is understood, fix it; if not, say so and keep investigating. A fallback is allowed only for a known, clearly bounded case, never as a catch-all that hides defects nobody has found yet.
9. **A document that describes the code is part of the code.** A stale description is worse than none, because it is believed. Update docs in the same change as the behaviour; mark a superseded section as superseded.
10. **Write comments for a stranger, in plain technical language.** A comment is read by someone who was not in the conversation that produced it. Name things as the code and the domain name them, not with phrases coined while discussing the work. State the mechanism, then the intent. Technical terms are good, since precision is the goal; length is fine; a phrase that needs the original conversation to decode is a private note, not a comment. *Example:* "a Hulking character ends a fight before it turns over and a Resplendent one never lands a blow worth a pill" says, for a stranger: "A build with high Might can end the fight in a single attack, and one with low Might can be killed before it acts; both produce rounds with almost no log entries, so these tests use a balanced build."
11. **Spend nothing that has not earned its place.** See 5.1.
12. **Notice drift.** Watch for mechanisms superseded by something newer, corrections whose cause was fixed elsewhere, fallbacks whose trigger can no longer happen, and rules that only half apply. If fixing one would derail the current task, add it to [pending-review-and-removal.md](pending-review-and-removal.md) with what would have to be true to remove it; never step over it silently.

4.4 **Design rules.**
- **One owner per concern.** Each piece of state, each phase of an interaction and each kind of input has exactly one owner. Two computations of the same fact give two answers that eventually disagree.
- **Declare once, read everywhere.** Shortcuts, channels, settings and terms are declared once, and handlers, UI and docs read the declaration. A hand-maintained list beside it drifts. Ask what kind of thing something is rather than checking it against a list of instances.
- **Enforce invariants mechanically**, with the type system or a contract test, not by memory. Prefer a required argument to a default a forgetful caller silently inherits.
- **Never depend on incidental ordering.** Listener registration order, effect dependency arrays and timing are not priority lists; a rule resting on one can invert in a later refactor.
- **Destructive decisions read the source of truth**, never a cache: flush pending writes, read the record, then act.
- **One word per concept.** If one word names two things, rename one.
- **Add a state branch only to close a failure you have reproduced**, and remove probes and scaffolding once the behaviour is confirmed.

4.5 **Structural cohesion.** The codebase should look as if it was built from one charted plan, even though it is built incrementally.
- When adding a component, check which of its building blocks other components already have. Where one exists, make it a shared block used by both, never a copy or a second version.
- Honour the existing architecture; never build a parallel structure beside it. Where both apps already have a feature, compare which does it better, in both directions, and let Joe decide which one becomes the shared version.
- Never put an element in another element's CSS class when it makes no semantic sense (for example, soundstage buttons inside the colour-swatch container class just because it looks right). Find what the two really share and make a parent class that both use.

4.6 **Moon mode.** Named after the moon landing: there was one shot, and it had to work the first time. When Joe says "moon mode", and by default whenever a rough first version would cost Joe a round of testing on his own machine, do not ship a basic version and refine it through his feedback. Instead: state the goal and the ways it can fail before writing code; take the approach the field would take (the literature or the standard technique), not the quickest; build the core as a pure, testable module; test it in the cloud against realistic synthetic or recorded inputs, including the hard cases (outliers, such as one input far louder than the rest, and timing jitter); iterate offline until it passes; report the measured results and name what cloud testing cannot cover.

4.7 **Verification matches the size of the change.** Pick the tier yourself and say which you picked.
- **Structural work** (new features, contracts, cross-cutting refactors, editor, scroll or performance code): a live check in the real app (not only code reading), the regression scripts that cover the area, the test suite, types and lint, an A/B check proving the new test fails without the fix, and the living docs updated.
- **A small, well-understood fix** (an isolated bug, a cosmetic tweak, a small addition with an obvious reach): reproduce it, make the minimal fix, confirm with a targeted live check that it resolves the problem. Do not run the full suites out of habit.
- **Never ship a speculative fix to timing-sensitive code your instrument cannot exercise.** After changing hook-level or ordering code, load the app once: the type checker does not catch everything. CLAUDE.md lists this repo's mandatory smoke checks.

4.8 **Diagnosing a defect that happens only sometimes**, cheapest and most decisive step first:
1. **Get the state difference, not the theory.** Ask Joe for the smallest difference between a run that works and one that does not ("works if I reload on X, fails on Y"). Only he can produce it, and it locates a bug faster than any amount of reading.
2. **Compare the two runs.** Log both. If the logs are identical through the suspect code, the fault is in runtime state or ordering, not in the branch you were about to rewrite.
3. **Take one measurement that splits the hypotheses.** For example the computed target, what the scroller could hold and where it actually ended: one read that rules out two of three explanations.
4. **Log every decision point, including the silent ones**: what was computed, which branch ran, and what each early return declined to do.
5. **Only then change code.**

4.9 **Visual glitches: the frame timeline method.** For a flicker or a jump on screen, record every painted frame headlessly and look at them in order; then fix it so the change is committed in a single frame.

4.10 **Native Android changes** name the platform behaviour they rely on and how it is tested, on the emulator in CI wherever possible. A desktop test of phone behaviour proves nothing about the phone.

4.11 **Tests: correctness or tuning.** A correctness test asserts a property no legitimate change can falsify (a chance stays inside 0..1, a saved round survives the disk). A tuning test asserts a value someone may legitimately change (how hard something hits, how long a fight lasts). The question is: could a legitimate tuning change make this assertion false without anything being broken? Only then is it a tuning test, and it may be suspended, visibly, while values are being tuned. **Never loosen a correctness test to fit new data**: widening a bound until the numbers fit turns it into a test of nothing and leaves no mark; if it fails, the code or the data is wrong. (ThockQuest's suspension switch: CLAUDE.md.)

4.12 **Documents: records and specifications.**
- **A record** describes work that has been done (a phase tracker, a decision ledger, a migration plan). Once the work ships, fold anything non-obvious into the living doc it belongs to and delete the record; do not archive it.
- **A specification** says what the code ought to do, and only its author retires it. Where it describes something unbuilt, the document is ahead and the code is behind; that is the document doing its job. If you did not write a document and it states intent rather than history, it is not yours to delete. (A specification was once deleted as if it were a record: `docs/adventure-game-design.md`, by `5523f8f`.)
- Keep the README minimal: version, install, build and release artifacts. Usage belongs in the user docs.

4.13 **Licences are requirements**, done now, not "before launch": font licences, credits in About, and the third-party notices every build generates.

4.14 **Windows file names.** Joe runs the desktop app on Windows, whose file system ignores case: never add two files whose names differ only in case.

## 5. Performance and resources

5.1 **Spend nothing that has not earned its place ("Scrooge McDuck").** Be as stingy with system resources as the famously stingy cartoon duck is with money. Every cost (a frame, an allocation, a listener, a worker round trip, memory held) must answer "is that needed?" with a good answer, or it goes. Make the smallest change at the right place, never a spread of guards and caches in the hope that one helps. Before resolving any change likely to affect performance, read the diff for obvious problems: work per keystroke or per frame, unbounded growth, a timer or loop nobody stops, memory kept that should be released. This is a code review, not a test battery. While iterating it can be looser; as a feature nears completion, accept nothing short of optimal.

5.2 **Cost follows what changed or what is visible, never the total size.** An operation that only needs the viewport or the edited region but costs in proportion to the whole document is a defect, not a trade-off. Try solutions in this order: an incremental algorithm that redoes only the changed part; the platform's own change tracking; moving necessary but non-blocking work off the critical path; rendering only what is on screen; structural chunking last. Scope every state update to exactly what changed, and let what did not change keep its object identity. Measure a performance fix before and after on realistic large inputs in the real runtime (a mock distorts anything that scales with size), report distributions (median, p95, max, dropped frames) rather than a mean, and name the next bottleneck. For memory, long-lived closures and caches can silently multiply what is kept: test for a fixed point, where repeating the action must not grow the heap.

5.3 **Prepare ahead what will be needed next.** Keep exactly the components likely to be needed next prepared in the background (decoded, built, loaded), and refresh them the moment their inputs change. Data that never changes (for example the pool's order) is built once when it is created, not when it is played. Hand over by a clean ready signal; never by an arbitrary wait or by polling on a hot path. Prepare precisely what is needed, with a footprint as small as possible but as large as smooth operation requires; never "load everything".

5.4 **Phone budgets.**
- Screen off: battery comes first. About 100 MB of RAM and large audio buffers are fine.
- Screen on: responsiveness comes first.
- App open in the foreground but not playing: may use as much RAM as when playing, so things can be prepared (5.3).
- In the background and not playing: hold no extra RAM.
- The phone visualizer holds above 60 frames per second.

## 6. Product principles

6.1 **Playback and navigation come first**, and are never compromised for another fix. Feedback to a tap is instant; playback follows as soon as possible; everything else may settle afterwards. The visualizer may lock on late, but must never delay navigation and must be exactly right once it has locked on. Diagnose playback problems from evidence and by bisecting, never by stacking guesses.

6.2 **The play invariant.** If the pool has songs, music is on and play is on, music plays, whatever order that state was reached in. If the playing song leaves the pool, the next one plays; if the pool becomes empty, play turns off and the screen shows a true empty state, with no leftover of the last song. Refilling the pool never starts playback by itself.

6.3 **One playback path.** Every way of playing, pausing, picking or switching goes through one native Transport, and every change to what is heard goes through one transition path. A playback bug is fixed there, never per entry point. Plan: [playback consolidation](https://claude.ai/artifact/P1xumwtX8iGsNK8xQ6qhu2).

6.4 **Audio behaviour** (the linked specs are authoritative):
- Fades: exactly four, named none, instant, short and long; which situation gets which is [docs/fades.md](fades.md). Any fade out to silence is instant.
- Volume: one perceptual curve everywhere (50% = −10 dB).
- Output device: a disconnect halts playback in place, leaving the play and schedule state untouched, and a reconnect resumes it snappily. Calls halt playback; short sounds duck it. Playback resumes by itself only on reconnect or when audio focus returns. On the phone a hold of play opens the output picker, the star button the play presets the car shares, and previous and next sit beside the song's position; on the desktop the dock's output button opens the picker, a hold of play the presets, and previous and next sit beside play. A hold on previous or next steps one folder or one artist in folder or artist order (Joe, 2026-12-20; the phone's places 2027-01-01).
- Schedule playback: scheduled entries are prearranged compositions, unaffected by live settings, and never mixed; the highest-priority entry owns all sound.
- Tabs: navigating in the Dashboard plays music and soundscape as their channels say; the Songs tab plays music only; the Soundscapes tab plays the soundscape only.

6.5 **The app never asks.** No confirmation prompts or dialogs: the app handles things itself and nothing is ever lost. It resumes where the user left off. Saves are debounced after each change; nothing polls.

6.6 **Local only.** No network access, except remote images the user opts into. The Android app has no INTERNET permission.

6.7 **One preset model** for every preset list (layouts, soundstages, soundscapes, keystroke sounds, visualizer and more): one entry is always active and the live settings ARE its settings; an edit goes into the active preset (there is no unsaved, pending preset); factory presets keep edits until restored; "+" copies the active one; every list shares the same dock row.

6.8 **Buttons show intent.** A button shows what pressing it will do. Play/pause only; there is no stop button.

6.9 **Data safety.** No data migrations while Notes is version 0.x; settings may be reset by a change. Notes themselves must never be lost.

6.10 **Caring for the user.** The apps exist to make people's lives a little better and to show them they were built with care; the benchmark is a user thinking "why don't other apps do that?".
- After "is it good enough?", ask "is it the best we can deliver?". Keep track of loose ends and close them.
- Users are not beta testers: every bug a user meets is our failure.
- Exclude no one: people with impaired vision, every major OS, older hardware, no technical background assumed.
- No nags, pop-ups, ads or dark patterns.
- Interactions are crisp and deterministic. Any smoothing or tolerance is deliberate and tied to a reason. Nothing redraws unless it changed; flicker and needless re-renders are bugs.
- Never show a wrong state first, even briefly: landing somewhere the user did not ask for and then correcting is the same defect as staying there.
- The interface teaches itself: position shows scope, a control's look shows how permanent it is, and missing controls show boundaries. Give one obvious path and keep power features available but out of a beginner's way; explanatory text in the interface is a sign the design did not do its job. A hidden gesture never duplicates a visible control.
- State changes are recoverable: actions are idempotent, so choosing something again reloads it safely.
- If a structural sacrifice is unavoidable, it must feel like a deliberate design choice, never a limitation the user has to put up with.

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
- The bars, named by what they do (Joe, 2027-01-01), from top to bottom:
  - **Tab bar**: the parts of the phone app (Soundkeeper, Notes, Library and so on). On the desktop it is the bar above a slot, with that slot's tabs; the sidebar's top buttons are its view buttons, not a tab bar.
  - **Section bar**: the row below it, with the sections of the chosen part. The desktop's sidebar has the same one.
  - **Dock**: everything below the page. It starts with the context bar where there is one, then come the buttons or the keyboard.
  - **Context bar**: its content depends on what the user is doing: info text, the pool description, presets, number keys, the keyboard's buttons.
  - **Key bar**: the programmable keys that belong to the keyboard and appear with it.
  Never "secondary" or "tertiary bar", "info bar", "the row under the tabs" or "the bar below". These names go for docs and new code too; an older name in code changes when that code is touched.
- "Schedule playback", never "schedule rows".
- The phone app becomes **Thockdown Soundkeeper**, always in full, once its rename lands (it is still Thockdown Soundscapes until then).

8.3 **Panels show controls, not captions.** No static label or unit text in panels; icons with concise tooltips carry the meaning. Numbers are at least 2pt larger than the surrounding text. Two exceptions: the F5 visualizer (a dashboard looked at rather than operated) names things in place, and a **text button** is used where an icon cannot get an action across at once.

8.4 **Spacing.** Every new visual element gets a spacing check against its neighbours and the desktop's equivalent; a zero gap is almost never right. The edge spacing is one `--spacing-regular`. No half pixels.

8.5 **User-facing text** includes only what changes what the user does: the controls, what each does, and the rules that decide what they see or hear. Leave out housekeeping (timeouts, fallbacks, recovery), however true. The User Guide is concise and uses on-screen names; a line about an interaction starts with the gesture in bold italics and a colon (***Tap:***). Tooltips are for users, not code commentary: if a tooltip would only make sense to someone who knows how the app is built, it belongs in a code comment. ThockQuest is an undocumented easter egg.

8.6 **A layout change lands in one frame (Joe, 2026-12-21).** Whatever changes the layout (a row folding open or shut, a page or panel swapped, chips replaced) is committed whole in a single frame: never the new part before the old one is gone, never an empty or half-built state while something loads. Anything the new layout waits on (a native read, a worker, a measurement) is read ahead or kept from the last time, and what arrives later may only repaint inside the geometry already on screen. This is a quality gate: check it with the frame timeline method (4.9) before handing over.

## 9. Working with Joe

9.1 **Paste-ready commands.** Whenever Joe has to run something, give him the exact command to paste.

9.2 **Phone diagnostics.** Joe is often on his phone only, with no adb. Diagnostic logs go to the in-app Debugging section (one split button per log: tap the top half to switch it on or off, hold it to clear; tap the bottom half to show the log, hold it to copy; a bottom half whose icon is not dimmed has new lines). When asking for one, name it as the section labels it. Details: CLAUDE.md, "Diagnostic traces".

9.3 **Communication.** Lead with the answer. Back claims with evidence (a link, a file and line, output) and say when something is inferred or unverified. Be as critical as the outcome requires, including of a request that rests on a flawed premise, but never critical for show. Show enthusiasm only when it is backed by real progress, in proportion to it. Report outcomes faithfully: what was verified, what was not, and what was skipped.
