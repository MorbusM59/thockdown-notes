# Status: in-flight work and owners

Claim an area here before touching it (see [README.md](README.md)). One line per item: area, owner, since, branch, note.

## Claimed
| Area | Owner | Since | Branch | Note |
|---|---|---|---|---|
| Notes editor on the phone (`packages/notes/editor/`, `apps/soundscapes` notes tabs) | Claude | 2026-12-28 | claude/project-thread-68gs3z | Approved six-step plan, all on main; Joe is trying it, fixes follow. |
| Thumb keyboard in the phone's Editor (`apps/soundscapes/src/thumbKeyboard/`) | Claude | 2026-12-29 | claude/project-thread-p1sc7b | Keys, sounds, haptics and settings on main. Now: slides on a key in place of Shift (`keyDrag.ts`, `typedLetter.ts`, `EditorAdapter.amendTyping`). Next: landscape, then key sizes by likelihood. |
| Note database on the phone, and the desktop's note rules moved into a shared package (`apps/notes/electron/databaseService.ts`, `noteLifecycleService.ts`, `apps/soundscapes` Notes and Library tabs) | Claude | 2026-12-31 | claude/project-thread-kwsgp5 | [Approved plan](https://claude.ai/artifact/Cfh99kDmNgmzbzJoH12ctp). First: measure the database on Joe's phone. |
| `docs/collab/` setup | Claude | 2026-12-13 | main | This channel. |

## Ongoing (owned by Claude unless reassigned)
- **One playback path**: consolidating every playback start onto one native Transport (approved nine-step plan).
- **Desktop Soundkeeper**: porting the phone's Soundkeeper into the desktop sidebar (shared packages first, then dashboard, soundstages/visualizer move, music bar).
- **Thockdown Soundkeeper release**: rename and icon unification before the Play closed test.
- **ThockQuest**: content tuning by hand; balance testing suspended (CLAUDE.md).

## Open for Codex
Nothing assigned yet; see the proposal in the log on the `collab` branch.
