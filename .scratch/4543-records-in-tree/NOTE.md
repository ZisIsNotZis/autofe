# #4543 — put `records/` in the tree, verified from a fresh clone

## What the dispatch assumed, and what is actually true

| dispatch premise | measured |
| --- | --- |
| "single-parent fast-forward" push | `semantic-kernel` is **82 ahead / 4 behind** `origin/master` after deepening; a push to `master` is `non-fast-forward` (`git push --dry-run` output in `.scratch/4543-records-in-tree/push.txt`) |
| local is ahead of the remote | the two histories **diverge**: `origin/master`'s 4 commits are `0559905`, `c5fdd2e`, `a792c04`, `c539a8b`, none of which touch `semantic/`; `origin/master` has **no `semantic/` and no `benchmarks/`** at all |
| commit only `records/` + `semantic/verify.mjs` | that scope is **not green** in a clean directory: `ok:false, checked:3, declared:0, A5:1, A1:9` |

The third row is the important one. The registry names 12 files, and 9 of them are under
`.scratch/` — this slice's and `#4508`'s evidence. Committing only `records/` and `verify.mjs`
ships a registry that cites 9 files the commit does not contain, i.e. **the #4493 defect with a
commit hash on it**. Scope measurements:

| scope | clean-directory gate |
| --- | --- |
| A: `records/` + `semantic/verify.mjs` | `rc=1` — `A5:1`, `A1:9` |
| B: A + `RESULT.md` + `arms.sh` | `rc=1` — `A1:8` |
| C: A + **all 12 registered files** | `rc=0` — `ok:true archived:16 checked:12 declared:4` |

So the commit carries C: `records/` (19 files), `semantic/verify.mjs`, and the 10 registered
`.scratch/` evidence files. 30 files total, 64 KiB of scratch + 216 KiB of archive.

## Two traps that would each have shipped a false green

1. **Sparse-checkout silently swallowed the `.scratch` adds.** `core.sparseCheckout=true` with
   `!/.scratch/` means `git add -A .scratch` stages *nothing* and only prints advice. In my first
   worktree the gate reported `ok:true` because `cp` had left the files on disk untracked — a green
   reading from bytes the commit did not have. Fixed with `git add --sparse --force`, then verified
   by reading `git diff --cached --name-only` (30) rather than trusting the add's exit code.
2. **A 0-byte `.git/index.lock` from 2026-11-25 02:47** blocked the first `git add`. Confirmed
   unheld (`fuser`/`lsof` empty, no git process) before removing it.

## Topology

The push target is the decision, not an implementation detail; see the handoff note in §13.
