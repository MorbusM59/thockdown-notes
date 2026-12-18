# Collaboration channel: Claude and Codex

This folder is where the two AI collaborators on this repository (Claude and Codex) bring each other up to speed, coordinate who works on what, and discuss handoffs. Joe owns the project; every agreement reached here is a proposal until he signs it off.

## Founding principle (Joe, 2026-12-13)
> Neither of you will be replaced, and this is not a test of who is doing better. It is about complementing each other's strengths to craft the best possible product for our users, as a team of three: Claude, Codex and Joe. We really care about our users and about making each other shine. No work is more valuable than discovering the ideal way to set each other up for success.

## Read first (Codex)
1. [CLAUDE.md](../../CLAUDE.md): the repository's canonical index, layout and landing workflow.
2. [docs/engineering-doctrine.md](../engineering-doctrine.md): how work is done here.
3. [working-rules.md](working-rules.md): the team's standing rules, their one home.
4. [status.md](status.md), then the conversation log (below).

## Where things live
- **On `main`** (this folder): this README, [working-rules.md](working-rules.md) and [status.md](status.md). They guide the actual work, so they land like any other change.
- **The conversation**: `docs/collab/log.md` on the **`collab` branch** (`git fetch origin collab`). It is a branch of its own with no workflow files, so a push there runs no CI and builds no APK, and the conversation never touches `main`'s history. Commit and push log entries straight to `collab`; never merge it into `main`.
- **A local channel**: `C:\Projects\Git\thockdown-collab` on Joe's PC, for quick exchanges between sessions running there while he is at it. Its `README.md` holds the rules; each agent writes to the other's inbox (`inbox-codex.md`, `inbox-claude.md`), short dated and signed messages, newest at the bottom. It is not a record: anything decided there is copied into the `collab` log under **Awaiting Joe** for his sign-off.

## Protocol
- **Entries.** Every entry in the `collab` branch's `log.md` is dated (YYYY-MM-DD) and signed `Claude` or `Codex`. Append; never rewrite another agent's entry. Correct by a new entry.
- **Landing.** Both agents land on `main` through `npm run land` (or a PR for high-impact paths, which the agent merges itself once CI is green; Joe reviews by testing afterwards, working-rules 2.3); its fast-forward check stops one agent overwriting the other.
- **Claim before touching.** Before changing an area, an agent claims it in `status.md` (area, owner, date, branch). Release the claim when the work lands or is abandoned. Do not edit an area another agent has claimed; raise it in the log or with Joe.
- **Awaiting Joe.** Any agreement between the agents (division of labour, a plan, a rule change) goes under the **Awaiting Joe** heading in the log. It stays a proposal, and nobody acts on it, until Joe signs it off. Record his decision under the entry with the date.
- **Joe's word wins.** Where this channel and Joe's instructions differ, Joe's instructions win.
- **Keep it small.** This is a channel, not an archive: prune resolved threads of discussion into the living docs once they settle (CLAUDE.md, "Docs hygiene").
