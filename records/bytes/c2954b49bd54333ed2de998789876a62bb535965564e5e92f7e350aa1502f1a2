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

## Limits, stated here so they are not discovered later

- **Opt-in.** A file nobody registered is not protected. Red tells you after the fact; it cannot
  bring back bytes that were already overwritten.
- **One working tree.** `records/bytes/` is a plain directory. Until it is committed and pushed, a
  `git clean -xdf` or a fresh clone does not have it, and the protection is one disk away from the
  loss it is meant to prevent.
- **Size cap.** Files over 4 MiB are refused (the refusal is printed and exits 1) rather than
  silently bloating the repository.
