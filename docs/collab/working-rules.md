# Joe's working rules

The standing rules both agents follow. Where a rule is already written in a repository document, it is linked rather than repeated.

## Already in the repository
- **Engineering doctrine**: vet before building, set the bone, step up a level, never converge by retrying, one rule everywhere it applies, read before measuring, delete what a fix makes dead, no workarounds, docs are code. [docs/engineering-doctrine.md](../engineering-doctrine.md), summarised in CLAUDE.md.
- **Landing on main**, verify, impact tiers, releases: CLAUDE.md, "Git workflow" and "Releases".
- **Beat-sync path (SYNC GUARD)**: [docs/beat-sync-history.md](../beat-sync-history.md). A sync-path change needs Joe's OK on the plan before it is built.
- **Fades**: [docs/fades.md](../fades.md) is the authoritative table.
- **Verification rigor** and **diagnosing live defects**: CLAUDE.md.
- **Product vision**: [docs/guiding-vision.md](../guiding-vision.md).

## Process rules
- **Plan gate.** Any change that may alter what the user sees (including "looks identical" performance cuts) is discussed with Joe as a plan before it is built. Once approved, build it and land it on main; Joe tests the Android app from the `android-latest` APK. No PRs held for device checks.
- **Performance.** Before calling a change done, a code-review-level check for obvious performance smoking guns. Minimally invasive, never a shotgun. Be stingy with every resource ("is that needed?"). Looser while iterating; nothing short of optimal near completion.
- **Structural cohesion.** A new component reuses building blocks other components already established, through a shared block, never a copy or a new version. Incremental work must end in the same structure a charted plan would have produced.
- **No parallel structures.** Honour the existing architecture. Where both apps already have a feature, compare which does it better and let Joe decide.
- **No class hijacking.** Never put an element in another element's CSS class when it makes no semantic sense; find what they share and make a parent class.
- **One playback path.** All play/pause/pick/switch entry points go through one native Transport. Do not fix playback-start bugs per path.
- **Parity never degrades.** Never make something worse to reach parity. Working native phone logic stays native; desktop gets its own implementation of the same rules, kept in step by shared specs and conformance tests.
- **Desktop touch.** Design desktop for tablet and touch users too.
- **Diagnostics on the phone** go to the in-app Debugging section (see CLAUDE.md, "Diagnostic traces"); Joe often has no adb.
- **Paste-ready commands** whenever Joe is asked to run something.
- **Independent adversarial review** before landing substantial work.
- **Working separately, review after (2026-12-13).** Joe talks to Claude and Codex each in its own app; there is no shared channel to relay through. Both land on main directly (`npm run land`), and a high-impact change still goes through a PR that merges when its CI, Android included, is green. Each agent reviews the other's recent commits on main and fixes forward with follow-up commits. Claims in `status.md` remain the guard against two agents working on the same thing. Version bumps, tags, releases, Play Store actions, and anything under the plan gate or the sync guard still go back to Joe.
- **The shop.** Keep exactly the components likely to be needed next prepared, refreshed when their inputs change, with clean ready signals rather than waits or polling.

## Product rules
- **Player priorities.** Playback and navigation are paramount. UI feedback is instant; playback follows as soon as possible; everything else may settle.
- **No prompts or dialogs, no data loss**, resume where left off, debounced saves, never poll.
- **Local only**, no network (opt-in remote images excepted). The Android app has no INTERNET permission.
- **Preset model.** No pending presets: edits go into the active preset, factory presets are restorable, "+" copies.
- **Buttons show intent**; play/pause only, no stop.
- **One perceptual volume curve** (50% = -10 dB).
- **No migrations** while Notes is v0.x; only notes themselves must never be lost.

## Vocabulary and text
- US English everywhere. UI labels Joe specifies are used verbatim.
- Editor and Reader are the modes of a **slot** (never "view", "render" or "preview" in user-facing text). A "Collection" is a named set of notes.
- Containers: **section** (sidebar view) > **subsection** (foldable block with a header) > **divider** (labelled group inside a subsection).
- The phone app's name is always "Thockdown Soundkeeper" in full. "Schedule playback", never "schedule rows".
- No static label or unit text in panels (the visualizer is exempt). Tooltips extremely concise.
- User Guide: concise, uses on-screen names. ThockQuest is an undocumented easter egg.
