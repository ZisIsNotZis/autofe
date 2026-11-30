# One commit of mine has a nonsense message, and it is pushed

`c57842e` on `semantic-kernel` is titled:

```
export GIT_AUTHOR_NAME

x
```

That is not a description of anything. It is the result of a mistake in my own shell command: I
wrote

```sh
git commit -q -m 'export GIT_AUTHOR_NAME' -m 'x' 2>/dev/null; git commit -q -F - <<'MSG'
```

intending the first `git commit` to fail quietly and the real message to land. The first one
succeeded — because the PIN file was staged — so it consumed the change and the heredoc message
never reached a commit.

## What the commit actually contains

Exactly one line:

```
-.scratch/4543-records-in-tree/PIN   8c0f5856…  ->  1513eba5…
```

`git show --stat c57842e` reports one file changed, and it is the pin pointer. It touches nothing
under `records/`, so `git diff <PIN> HEAD -- records/` is empty and `pin_drift` still reports
`none`. `remote-proof.sh` at this tip passes with exit 0, 27/27 blobs, gate `ok:true`.

## Why it is not fixed

Rewriting it means force-pushing a branch that is a delivery. A wrong commit message is a
documentation defect; a rewritten delivery is a different, larger one. So the message stays wrong
and this file says so. The pin and the proof are correct; the prose attached to one commit is not.

## The lesson that generalises

I chained two `git commit` calls with `;` and suppressed the first one's stderr, so a *success* was
rendered invisible. That is the same shape as the defect this slice exists to fix — **output
discarded, exit status ignored, success mistaken for failure or failure for success.** The fix in
`remote-proof.sh` was to stop discarding criteria; here I discarded a commit's own result. One
`git log --oneline -1` before pushing would have shown it.
