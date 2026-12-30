# Status: in-flight work and owners

Claim an area here before touching it (see [README.md](README.md)). One line per item: area, owner, since, branch, note.

## Claimed
| Area | Owner | Since | Branch | Note |
|---|---|---|---|---|
| Notes editor on the phone (`packages/notes/editor/`, `apps/soundscapes` notes tabs) | Claude | 2026-12-28 | claude/project-thread-68gs3z | Approved six-step plan, all on main; Joe is trying it, fixes follow. |
| Thumb keyboard in the phone's Editor (`apps/soundscapes/src/thumbKeyboard/`) | Claude | 2026-12-29 | claude/project-thread-p1sc7b | First version, key sounds (`packages/keystrokes/`) and haptics on main; Joe is trying them. Now: the sounds through an engine of their own (`cpp/keySound*`, `KeySounds.java`), touch caught natively. |
| What a phone edit writes into its file (`packages/notes/text/keepFileText.ts`) | Claude | 2026-12-30 | claude/brave-pasteur-17yaox | Issue #339 only; nothing else of the phone's Notes. |
| `docs/collab/` setup | Claude | 2026-12-13 | main | This channel. |

## Ongoing (owned by Claude unless reassigned)
- **One playback path**: consolidating every playback start onto one native Transport (approved nine-step plan).
- **Desktop Soundkeeper**: porting the phone's Soundkeeper into the desktop sidebar (shared packages first, then dashboard, soundstages/visualizer move, music bar).
- **Thockdown Soundkeeper release**: rename and icon unification before the Play closed test.
- **ThockQuest**: content tuning by hand; balance testing suspended (CLAUDE.md).

## Open for Codex
Nothing assigned yet; see the proposal in the log on the `collab` branch.
