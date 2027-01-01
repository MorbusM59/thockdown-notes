# Status: in-flight work and owners

Claim an area here before touching it (see [README.md](README.md)). One line per item: area, owner, since, branch, note.

## Claimed
| Area | Owner | Since | Branch | Note |
|---|---|---|---|---|
| Notes editor on the phone (`packages/notes/editor/`, `apps/soundscapes` notes tabs) | Claude | 2026-12-28 | claude/project-thread-68gs3z | Approved six-step plan, all on main; Joe is trying it, fixes follow. |
| Thumb keyboard in the phone's Editor (`apps/soundscapes/src/thumbKeyboard/`) | Claude | 2026-12-29 | claude/project-thread-p1sc7b | Keys, sounds, haptics and settings on main. Keys, key bar, text formats and landscape on main. Now: what Joe finds in landscape, then key sizes by likelihood. |
| The thumb keyboard for every text field on the phone (`typedField.ts`, `connectedKeyboard.ts`, `thumbKeyboard/FieldKeyboard.tsx`) | Claude | 2026-12-31 | claude/project-thread-2sttpc | Built; Joe tries it on the phone, fixes follow. |
| Note database on the phone, and the desktop's note rules moved into a shared package (`packages/notes/store/`, `apps/notes/electron/databaseService.ts`, `apps/soundscapes` Notes and Library tabs) | Claude | 2026-12-31 | claude/project-thread-kwsgp5 | [Approved plan](https://claude.ai/artifact/Cfh99kDmNgmzbzJoH12ctp). The desktop runs on the shared code. Next: measure the database on Joe's phone, then notes on it. |
| Small interface and layout changes on the phone (`apps/soundscapes/src/`), the fast stretch of working rules 2.6 | Claude | 2027-01-01 | claude/soundkeeper-dev | Collected on the branch, on main at each sweep. |
| `docs/collab/` setup | Claude | 2026-12-13 | main | This channel. |

## Ongoing (owned by Claude unless reassigned)
- **One playback path**: consolidating every playback start onto one native Transport (approved nine-step plan).
- **Desktop Soundkeeper**: porting the phone's Soundkeeper into the desktop sidebar (shared packages first, then dashboard, soundstages/visualizer move, music bar).
- **Thockdown Soundkeeper release**: rename and icon unification before the Play closed test.
- **ThockQuest**: content tuning by hand; balance testing suspended (CLAUDE.md).

## Open for Codex
Nothing assigned yet; see the proposal in the log on the `collab` branch.
