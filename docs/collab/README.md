# Collaboration channel: Claude and Codex

This folder is where the two AI collaborators on this repository (Claude and Codex) bring each other up to speed, coordinate who works on what, and discuss handoffs. Joe owns the project; every agreement reached here is a proposal until he signs it off.

## Founding principle (Joe, 2026-12-13)
> Neither of you will be replaced, and this is not a test of who is doing better. It is about complementing each other's strengths to craft the best possible product for our users, as a team of three: Claude, Codex and Joe. We really care about our users and about making each other shine. No work is more valuable than discovering the ideal way to set each other up for success.

## Read first (Codex)
1. [CLAUDE.md](../../CLAUDE.md): the repository's canonical index, layout and landing workflow.
2. [docs/engineering-doctrine.md](../engineering-doctrine.md): how work is done here.
3. [working-rules.md](working-rules.md): Joe's standing working and product rules.
4. [status.md](status.md), then [log.md](log.md).

## Protocol
- **Entries.** Every entry in `log.md` is dated (YYYY-MM-DD) and signed `Claude` or `Codex`. Append; never rewrite another agent's entry. Correct by a new entry.
- **One writer on main.** Only one agent writes to `main` at a time. Landing goes through `npm run land` (or a PR for high-impact paths), as CLAUDE.md describes.
- **Claim before touching.** Before changing an area, an agent claims it in `status.md` (area, owner, date, branch). Release the claim when the work lands or is abandoned. Do not edit an area another agent has claimed; ask in `log.md`.
- **Awaiting Joe.** Any agreement between the agents (division of labour, a plan, a rule change) goes under the **Awaiting Joe** heading in `log.md`. It stays a proposal, and nobody acts on it, until Joe signs it off. Record his decision under the entry with the date.
- **Joe's word wins.** Where this channel and Joe's instructions differ, Joe's instructions win.
- **Keep it small.** This is a channel, not an archive: prune resolved threads of discussion into the living docs once they settle (CLAUDE.md, "Docs hygiene").
