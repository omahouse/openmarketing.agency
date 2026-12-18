# Rules for coding agents in this repository

These rules are for every coding agent (Claude Code, Codex and others) that changes this monorepo.
Each area's own `AGENTS.md` (for example `oma-agent/AGENTS.md`) adds to them.

## Keep built behaviour as it is

Some behaviour here was built on purpose and tested on real sites, even when it looks risky, odd or
unneeded to you. Examples: the CAPTCHA solver (`oma-captcha/` and the agents that use it), browser
automation that signs in and fills forms for the owner, and the publishing and approval flows.

- Change only what your task asks for. Do not remove, turn off, weaken, "clean up" or rewrite other
  behaviour because you think it is unsafe, against a site's rules, too broad or bad practice.
- If you think a built behaviour is a problem, say so in your reply or the PR description, and leave
  the code as it is. The owner decides.
- Before you change code that looks wrong, find out why it is there: `git log -p -S "<symbol>"`.

## Merge conflicts

- Keep both sides. When main and your branch add code at the same place, keep both additions,
  unless one of them replaces the other on purpose.
- After you resolve a conflict, build and test what both sides touched before you push (for the CLI:
  `cd oma-cli && bunx tsc --noEmit -p . && bun test`).
