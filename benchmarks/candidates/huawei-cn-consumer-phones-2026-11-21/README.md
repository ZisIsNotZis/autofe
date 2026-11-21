# Frozen candidate — huawei-cn-consumer-phones (2026-11-21)

The first independent case frozen as a candidate. It is **not** holdout content: it is a
development case whose verdict was already recomputed by command in #1249, now frozen so that the
verdict can be recomputed later from fixed bytes and cannot be silently rewritten.

## What the case judges

One business task, in the words the case record uses:

> Show the phones whose source-stated reference starting price is at or below a budget, and never
> present an unpriced phone as if it had a known price.

The expected answer is re-derived from `source/dom-1440.html` by structure only — one row per
`class="product-wrap"` card, identity from the tail of the `product-title` href, price from the
number inside `class="price-origin"`. `derive-expected.mjs` contains no product name, no price and
no record id. The observed answer comes from the delivered page through the reader's own numeric
control (`find-phone` task, `price`, `lte`, threshold), read as `[data-record]` ids.

Judgement at thresholds 2000 / 3000 / 5000 / 10000 is two-directional, and an unpriced phone
appearing under any bound fails separately ("never priced is not zero").

## Entry

```
node benchmarks/candidates/huawei-cn-consumer-phones-2026-11-21/judge.mjs
```

Exit 0 = every frozen file matches `MANIFEST.json`, the page's inlined model equals the frozen
`model.json`, and all four thresholds agree in both directions. Exit 1 = one of those failed, and
each failure is printed with the file or record ids involved.

Because the identity step runs first, editing any frozen byte cannot change the verdict quietly —
it fails as an identity mismatch that names the file and both digests.

## Proving the freeze has teeth

```
node benchmarks/candidates/huawei-cn-consumer-phones-2026-11-21/tamper-check.mjs
```

Flips exactly one byte in `prototype.html`, then `model.json`, then `source/dom-1440.html`, runs the
entry after each flip, and restores the original bytes. Each flip must produce `exitCode:1`,
`stage:"identity"` and a line naming that file. `restored:true` confirms the bytes came back.

## Re-freezing

`freeze.mjs` refuses to overwrite an existing `MANIFEST.json` unless given `--refreeze`, and when it
does re-freeze it keeps the previous manifest under `supersededManifest`. A silent re-hash would make
the freeze meaningless, so it is not offered.

## What this does not prove

- It does not prove the tool generalises. It is one development case, chosen because its judgement
  chain is the most complete one available; the holdout register is untouched and no holdout content
  was read to build this.
- It does not prove the whole site. Only the price-budget task is judged; series filtering, specs,
  comparison and purchase handoff are outside this candidate.
- The `toolchain` section of `MANIFEST.json` pins the four harness modules the entry imports. If the
  engine moves, the entry reports drift instead of re-judging against new code. That is deliberate:
  a candidate is a statement about a fixed pair of bytes and a fixed ruler.
- `prototype.html` and `model.json` are committed here although `benchmarks/COMMIT-CONTENT.md` §三
  keeps generated artifacts out of version control. The exception is the reason this directory
  exists: a frozen candidate whose judged bytes live only in a working tree cannot be re-verified by
  a third party from a clone. The copy is bound by `MANIFEST.json` and is not used to rebuild any
  other case.
