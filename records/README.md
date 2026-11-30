# Signed bytes — register an edit before you make it

`#4493` signed `semantic/verify.mjs` = `81f9d54346fa92adf707d7700e2a6fce75e6ef3f168b9edefe5f317dc27827e7`
and that byte version is gone: not on disk, not in `HEAD`, not in any git object, not reproducible.
A signed digest that cannot be turned back into bytes is a claim, not evidence. This directory is the
structural answer: **archive the bytes under their own digest, then edit.**

## Use it

```sh
node records/signed-bytes.mjs register semantic/verify.mjs --reason "why this edit"
$EDITOR semantic/verify.mjs
node records/signed-bytes.mjs register semantic/verify.mjs --reason "what the edit did"
node records/signed-bytes.mjs            # the gate; exit 0 only if nothing is inconsistent
```

`register` archives the file's current bytes as `records/bytes/<sha256>` and appends one row to
`records/REGISTRY.jsonl`. Run it **before** the first edit of any file whose digest is signed or
declared anywhere. The second call after the edit closes the pair; the two rows together read
`old → new` with a time and a reason.

```sh
node records/signed-bytes.mjs show 8e8fba78…            # print the archived bytes' digest and size
node records/signed-bytes.mjs show 8e8fba78… --out /tmp/verify.mjs   # write them back out
```

## What the gate asserts

| assertion | question | red means |
| --- | --- | --- |
| `A0` | does the registry parse, is `n` contiguous, are fields well formed? | the ledger itself is damaged |
| `A1` | do the bytes on disk equal the last registered digest for that file? | someone edited a registered file without registering |
| `A2` | does every registered digest have an archived blob that really hashes to it? | the archive is missing or corrupted — the digest is a claim again |
| `A3` | does every row's `previous` equal the previous row's digest for that file? | a registry line was rewritten |
| `A4` | is every file with a `loss` row re-anchored by a later `register` row? | a known-unrecoverable digest was declared and then forgotten |

A `loss` row records a digest that was signed and then lost before this mechanism existed. Losses are
**never** green: every run prints them. They cannot be turned into archives, because the bytes are
gone — recording one is the honest alternative to quietly deleting the claim.

## Two separate states — do not read them as one

- **Signed/archived bytes: done, and re-verifiable by anyone.** The archive is in the tree and the
  gate runs from the remote, pinned to a commit:

  ```sh
  bash .scratch/4543-records-in-tree/remote-proof.sh        # exit 0 = pinned commit proven
  bash .scratch/4543-records-in-tree/arms.sh               # exit 0 = all 6 arms behaved as declared
  ```

  The proof pins a commit sha (not a branch), fetches blobs on demand, and exits non-zero naming
  the criterion that failed — `pin`, `blobs`, `gate`, or `criterion`.
- **Ordinary product entry (the five development cases and their business acceptance): still not
  done.** Nothing in this directory proves a user flow works. The archive proves that bytes which
  were signed can still be produced; it says nothing about whether they are correct.

## Staging trap in this repository (read before committing anything under `.scratch/`)

`core.sparseCheckout=true` is set here, with `!/.scratch/` in `.git/info/sparse-checkout`. So
`git add -A .scratch` **stages nothing** and prints only a hint — a "successful" add that did
nothing. The gate then reads the files off disk (`cp` left them there), reports `ok:true`, and the
commit does not contain them. Use:

```sh
git add --sparse --force <paths>
git diff --cached --name-only | wc -l      # check the count; do not trust the add's exit code
```

`git add --sparse` is also why a 0-byte `.git/index.lock` from a crashed process can block the
first add; confirm nothing holds it (`fuser`/`lsof`) before removing.

## Pruning is a reviewed decision, not housekeeping

A blob may be deleted **iff** no registry row cites its digest and no `DELIVERY-HASHES` block declares
it. Pruning rewrites `REGISTRY.jsonl` and `bytes/` together, and `A3` cannot detect that — a
consistent rewrite of both leaves no external anchor. So pruning is a supervisor decision, made
as a commit that states which rows were dropped and why. The 4 MiB cap is a per-file refusal, not
a constant to raise.

## Limits, stated here so they are not discovered later

- **Opt-in.** A file nobody registered is not protected. Red tells you after the fact; it cannot
  bring back bytes that were already overwritten.
- **Was one working tree; is now in the tree.** This used to say the archive lived on one disk.
  It is now committed on `semantic-kernel` and provable from a fresh clone of the remote (§ above).
  The remaining gap is different and narrower: protection is **opt-in** (previous bullet), and an
  edit made without running `register` first still destroys the old bytes — the gate names it
  afterwards, but nothing brings those bytes back.
- **Size cap.** Files over 4 MiB are refused (the refusal is printed and exits 1) rather than
  silently bloating the repository.
