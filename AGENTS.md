# PocketRepro

## Language

Use English for repository content, including documentation, user interface
copy, code comments, and tests. Explain project work to the user in Spanish.

## Current demo

Use the IT incident reporting demo at `/incidents`. Follow the
[demo guide](examples/incident-reporting/README.md) for reproduction steps and
the [project README](README.md) for the roadmap.

## Working cadence

Work one step at a time. Scope each commit to the work verified that day.
Tell the user when a check requires a physical phone.

## Branches and pull requests

- One task uses one worktree and one branch, created from `dev`.
- Task branches merge into `dev` through a pull request. A complete, tested block
  of work moves from `dev` to `main` through another pull request.
- Before merging, the maintainer reviews the diff, checks that the pull request
  targets the correct branch, and waits for the `verify` check to pass.
- After merging, the maintainer deletes the task branch and its worktree. Never delete `dev`.

## Worker agents

- Start only with a brief that states the context, a closed list of files, what
  is out of scope, the exact verification commands, and the report format.
- Change only the files listed in the brief. If a verification fails, stop and
  report it.
- Never push, open a pull request, or merge. The maintainer does that.

## Commits

- Use Conventional Commits: `feat`, `fix`, `docs`, `chore`, `ci`, or `test`.
- The maintainer is the author of every change. Credit AI assistance with an
  `Assisted-by: AGENT:MODEL` trailer, never with `Co-Authored-By`.
- Stage files by name. Never use `git add .`.
- Never rewrite published history: no interactive rebase, no amending published
  commits, and no force push.

## Secrets

Never print the value of a secret. Refer to environment variables by name only.

## Closing GitHub issues

For every GitHub issue you close, post an English comment summarizing the outcome
and how it was verified. Include the evidence in the comment or link to it.
Attach original screenshots when available after removing private addresses and
other sensitive details.
