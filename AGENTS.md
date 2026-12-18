# Thockdown across devices

This workspace contains Notes and Soundkeeper. Use one conversation per issue. A device change does not change the owner or start a second implementation.

## Resume

1. Read [CLAUDE.md](CLAUDE.md) for the repository layout and Git workflow, then follow [the collaboration protocol](docs/collab/README.md), including the engineering doctrine and working rules. Use [the roadmap](docs/roadmap.md) for product direction.
2. Check local changes before switching branches. Fetch origin and read the latest [ownership register](docs/collab/status.md) on main and on the relevant topic branch. Read the [handoff log](https://github.com/MorbusM59/thockdown-notes/blob/collab/docs/collab/log.md) on the separate `collab` branch. With Git, use `git show origin/collab:docs/collab/log.md`. With a connector, fetch each file at its explicit ref. Report any missing access.
3. Match the topic to its latest handoff. Compare the recorded commit with the remote tip and inspect intervening changes. If already landed, verify the result before doing more work. For a status question, report the current state without making changes.
4. For implementation, claim the area in the working branch's status file. Existing ownership comes first, then expertise. Joe resolves ties. Codex handles images. Preserve local edits and avoid concurrent writes to the same files.

## Work and hand off

- Use the repository landing workflow for independent work. For joint work use `colab-<topic>`, record one rebase owner, and coordinate before rewriting shared history. Land it once the agreed plan is built and CI is green; Joe reviews by testing after the merge. Never merge the separate `collab` log branch.
- Run the relevant checks and follow the verification gate in CLAUDE.md. Distinguish a pushed branch, a merged change and a released build. Verify the remote commit before reporting it.
- When work crosses devices or owners, append a dated, signed entry on the log branch. Include topic, owner, branch and commit, what changed, checks passed or skipped, and the next concrete action with its acceptance criteria. Record any decision Joe still needs to make. Keep credentials, private chat text and unrelated context out.
- Before appending, refresh the log and preserve other entries. If the branch moves, re-read it and check for a duplicate before appending. On completion, record the result against the same topic and release the claim. A handoff is a record. It does not wake another session.
