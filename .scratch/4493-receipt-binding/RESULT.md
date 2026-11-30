# #4493 — a green receipt that did not name the page it judged

Chrome slot taken when 0 live chrome processes were running (one two-day-old `[msedge.exe] <defunct>`),
used once, released at the end. No commit/push, no holdout, no paid work, the 8 stale cases were not
regenerated, the #3226 twelve gates were not re-run.

## 1. What was wrong, stated as a measurement

`benchmarks/cases/huawei-cn-consumer-phones/accept-price-budget.json` (preimage `89b35fc7…`) reported:

```json
{"ok": true, "model": "prototype.html", "sourceRows": 54, "sourceUnpriced": 11,
 "thresholds": {"2000": 6, "3000": 10, "5000": 18, "10000": 36}, "failures": [],
 "sourceSHA256": "73e5629a…"}
```

`"model": "prototype.html"` is a **file name**, not bytes. I measured what that left open:

- the receipt's **source half was still true** — recomputed from the frozen DOM offline,
  `dom-1440.html` = `73e5629a…`, 54 rows / 11 unpriced / 6-10-18-36, byte-for-byte the receipt's numbers;
- its **page half named nothing** — the pre-regeneration page `49c8c625…` and today's `5605ab29…`
  produce equally valid receipts under that schema. Same class as the jump guard: a pass that does
  not name what it measured.
- every acceptance receipt in the repo predated the page now on disk (huawei receipt 11-21 20:59 vs
  page 11-26 05:31). That is why the receipt could go stale without anything going red.

## 2. The fix — page identity, an arm field, and a receipt that cannot be overwritten

`accept-price-budget.mjs` `9249f67f180887d0f05b21b7b1bdec5e30a62897d1cda95b38d906740464f956` →
**`cd5c625243b471584de5c7206061e8f335773dcd3adbe7e196bb2064f32f6be5`**.

- `pageSHA256` — digested from the **same buffer** written to the temporary lab, which
  `createArtifactHost` re-verifies against the manifest before serving anything.
- `servedSHA256` — an **independent** `fetch()` of `host.origin`, hashed. Two numbers that must agree;
  if the bytes on the wire ever differ from the named page, the receipt shows it instead of hiding it.
- `arm: 'page' | 'model'` — `model` no longer carries two meanings. It stays the file name it always
  was, and the arm says which kind of input produced the verdict.
- **Alternate arms no longer overwrite the official receipt.** `--page ./custom.html` used to resolve
  to `./accept-price-budget.json` — the official receipt's own path whenever the alternate page sits
  in the case directory. That is the overwrite the supervisor reproduced on the sibling range script.
  Now only the default arm writes the case receipt; alternates write
  `<basename>.accept-price-budget.<arm>.json` beside their own input.

No threshold, judgement or the four numbers were touched.

## 3. The ordinary-entry run (local HTTP, the page's own task button and controls)

`node benchmarks/cases/huawei-cn-consumer-phones/accept-price-budget.mjs` → **rc=0, 3 s**:

```json
{"ok":true,"arm":"page","model":"prototype.html",
 "pageSHA256":"5605ab2950284dfc8f2d7d666453aefa6ce4c95ae9901a4c0b27b73ec7364e53",
 "sourceRows":54,"sourceUnpriced":11,
 "thresholds":{"2000":6,"3000":10,"5000":18,"10000":36},
 "failures":[],
 "servedSHA256":"5605ab2950284dfc8f2d7d666453aefa6ce4c95ae9901a4c0b27b73ec7364e53"}
```

`pageSHA256` = `servedSHA256` = the page on disk. The thresholds are the same four numbers as before,
so the binding changed the receipt, not the verdict.

## 4. Negative arms — each reds on its own assertion

**(a) A page whose business content actually changed** (built through the official builder from a model
with two 9499-priced records raised to 999999), served as `--page .../custom-mutated.html` from **inside
the case directory** — reproducing the overwrite scenario as well as the judgement:

```
rc=1
{"ok":false,"arm":"page","model":"custom-mutated.html",
 "pageSHA256":"268dd0ee7b33f3485b5afc2b92b70b62d8bfd1d9ab53ae80a72df30c18877056",
 "thresholds":{"2000":6,"3000":10,"5000":18,"10000":34},
 "failures":["threshold 10000: 2 source-priced rows missing from the page (mate80-pro-max-fengchiban, mate90-pro-max)"],
 "servedSHA256":"268dd0ee7b33…"}
```

The digest followed the served bytes, the judgement reddened, and the official receipt was **byte-identical
before and after** (`e17482cf…` both sides) — the overwrite defect is closed, measured not asserted.

**(b) The gate has teeth.** `benchmarks/receipt-bindings.mjs` is a new browser-free gate; four mutants in a
throwaway copy of the tree (`gate-teeth.sh`, log `teeth.log`):

| arm | rc | message |
|---|---|---|
| baseline copy | 0 | `(bound=1 unbound=6 complete=False)` |
| bound receipt names an old page | 1 | `STALE BINDING -- receipt names page 000000000000 but …/prototype.html is 5605ab295028` |
| served ≠ named | 1 | `pageSHA256 5605ab295028 but the host served aaaaaaaaaaaa` |
| unbound and unregistered | 1 | `NO PAGE IDENTITY and not a registered exception` |
| **page regenerated after judging** (the original defect) | 1 | `STALE BINDING -- receipt names page 5605ab295028 but …/prototype.html is b8ed130ecae0` |

Arm 4 is the defect itself: a page rebuilt after the receipt was signed is now caught in a gate, not
noticed later by luck.

## 5. The gate runs every round, and says what it does not cover

`semantic/verify.mjs` gains one step beside the analogous identity check:

```js
await run('acceptance receipts name the page they judged',['../benchmarks/receipt-bindings.mjs'],'current-receipt-bindings.log');
```

It reports **two** verdicts on purpose: `ok` (no receipt is false about its page) and
`complete` (every receipt was actually checked). Today `ok:true`, `complete:false` —
**1 bound, 6 registered unbound**, and it prints:

> `NOT VERIFIED BY THIS GATE: 6 receipt(s) name no page and are registered exceptions; this gate certifies only the 1 bound receipt(s).`

A single `ok:true` while six receipts name nothing would have been the very defect the gate exists for.

The six registered exceptions, each measured present rather than assumed:
`gov-uk-ni/accept-weekly-band`, `huawei/accept-price-range`, `huawei/accept-price-range.red`,
`linear/accept-group-pair`, `sspai/accept-attire-discovery`, `sspai/accept-multi-value`.

## 6. Round-chain check — what I proved, and what I failed to prove

I ran `node semantic/verify.mjs` with `AUTOFE_SKIP_BROWSER=1` and my own wall-clock cap killed it:
**rc=124 after 900 s**, stopped while it was still in the test step (`verify-skip-browser.log`, 7 lines).
So I did **not** observe a full round. What that run does establish is that the round reaches the new
step's position without error and that the pre-existing red appeared unchanged:
`semantic and domain tasks (exit 1)` — `NI exact labels … legacy model`, the sparse-checkout fixture gap
recorded in #3253, not something this slice touched.

**A trap worth recording, because I fell into it.** After the timeout I read `semantic/evidence/current.json`
and took its `failures` as this round's. It is not: the file is written in `finally`, the timed-out round
never got there, and the copy on disk still lists **browser steps**, which a `AUTOFE_SKIP_BROWSER=1` round
cannot have produced (`ok:false`, 24 steps). A ledger that survives a killed round reads exactly like a
fresh one. I backed it up to `.scratch/4493-receipt-binding/evidence-backup/` (78 files) before the run
precisely so this could be told apart afterwards.

What I did verify is the step itself, with the exact cwd and argv `verify.mjs` uses
(`cwd=semantic`, `node ../benchmarks/receipt-bindings.mjs`): **rc=0, 0 s**, and the step writes its own
report to `benchmarks/evidence/receipt-bindings.json` (`ok:true, complete:false, bound:1, unbound:6`) —
so the gate's verdict is durable evidence, not only a console line.

The huawei rebuild the round performs was measured **deterministic** (`5605ab29…` before and after
`build-model.mjs`), so the binding survives the round's own rebuild rather than reddening on it.

**Not proved:** that a complete round is green with this step in it. That needs one clean full run, which
is the next slice's first action (no browser required).

## 7. What this receipt can and cannot claim

**Can claim:** this verdict is about the page whose bytes hash to `5605ab29…`, and the host actually
served those bytes (`servedSHA256` agrees); the four thresholds and both directions were re-derived
from the frozen source `73e5629a…`; a page whose prices changed reds the same entry and is named; a
page regenerated after judging is now caught by a gate that runs every round.

**Cannot claim:** that the *business conclusion* is signed — `pageSHA256` binds the **page**, not the
model or the editorial judgement behind it (`model.json` is a separate artifact with its own digest).
That sspai's three receipts and the other five unbound ones are current — they are registered unknowns,
not passes. That the 8 stale-pinned cases are correct. That any case is *accepted* end to end.

## 8. sspai — judgement only, not changed

All three sspai acceptance receipts are in the same unbound state and are registered as exceptions, not
fixed: `accept-attire-discovery.json` and `accept-multi-value.json` carry no `pageSHA256`, and
`accept-multi-value.json`'s `sourceSHA256` is `f387e174…` = `transcriptions.json` while its `dom-1440.html`
is `5ae878fd…` — a **different source identity**, so a naive uniform rule would have booked a false red on
it. Each case needs its own re-run with its own page digests; that is the next slice, not this one.

## 9. Files, preimages, rollback

| file | before | after (bytes on disk, verified below) |
|---|---|---|
| `benchmarks/cases/huawei-cn-consumer-phones/accept-price-budget.mjs` | `9249f67f180887d0` | `cd5c625243b47158` |
| `benchmarks/cases/huawei-cn-consumer-phones/accept-price-budget.json` | `89b35fc7d594962d` | `e17482cfa0f68904` |
| `benchmarks/receipt-bindings.mjs` | (new) | `026e46ddf1d13085` |
| `semantic/verify.mjs` | `56439d3cdeca07f3` | `81f9d54346fa92ad` |

The four full 64-digit digests of the delivered files, declared for verification. This block is the
single place the delivery states its own identities; `delivery-hashes.mjs` checks it against the bytes
and reds if they disagree:

<!-- DELIVERY-HASHES
cd5c625243b471584de5c7206061e8f335773dcd3adbe7e196bb2064f32f6be5  benchmarks/cases/huawei-cn-consumer-phones/accept-price-budget.mjs
e17482cfa0f689049b2a1ec113148ed51cb8693678b7735f7f5330f4d2939a37  benchmarks/cases/huawei-cn-consumer-phones/accept-price-budget.json
026e46ddf1d13085100c4f7ecf80ba59041caea48e697e36cf1ab6ed8821442b  benchmarks/receipt-bindings.mjs
81f9d54346fa92adf707d7700e2a6fce75e6ef3f168b9edefe5f317dc27827e7  semantic/verify.mjs
-->

`sha256sum -c .scratch/4493-receipt-binding/SHA256SUMS-after.txt` (all four `OK`):

```
benchmarks/cases/huawei-cn-consumer-phones/accept-price-budget.mjs: OK
benchmarks/cases/huawei-cn-consumer-phones/accept-price-budget.json: OK
benchmarks/receipt-bindings.mjs: OK
semantic/verify.mjs: OK
```

Preimages in `.scratch/4493-receipt-binding/preimage/` with its own `SHA256SUMS.txt` (the three
*before* values only — it does not contain the after values, and nothing in this document says it does).
Rollback: restore those preimages and delete the new gate plus its `verify.mjs` step; nothing else moved.

The §4a experiment page and its arm receipt were **removed from the case directory** (a case directory
should hold case files, not experiments). They now live in scratch:
`.scratch/4493-receipt-binding/custom-mutated.html` and `.../arm-receipt-mutated.json`.

The arm receipt also shows the new naming rule doing its job: the alternate run wrote
`custom-mutated.html.accept-price-budget.page.json` **beside its own input**, not over
`accept-price-budget.json` (which stayed `e17482cf…` throughout).

---

# #4502 — the delivery's own hash was unverifiable (same defect class, one level up)

I wrote `accept-price-budget.mjs` `9249f67f…` → **`b7a8d0f4…`** and told the reader to check
`SHA256SUMS.txt` for the final value. Both were wrong, and the supervisor measured it:

- the invented `b7a8d0f4…` does not exist on disk (`grep -rn b7a8d0f4` matched only this document);
- `.scratch/4493-receipt-binding/SHA256SUMS.txt` was never written — only `preimage/SHA256SUMS.txt`
  existed, and it holds the three *before* values.

A hash a reader cannot verify, and a pointer to a file that is not there, is exactly "green but it does
not say what it measured". I had created the same defect I was fixing, one level up.

## The real values (from disk, not typed)

| file | 64-digit digest |
|---|---|
| `accept-price-budget.mjs` | `cd5c625243b471584de5c7206061e8f335773dcd3adbe7e196bb2064f32f6be5` |
| `accept-price-budget.json` | `e17482cfa0f689049b2a1ec113148ed51cb8693678b7735f7f5330f4d2939a37` |
| `receipt-bindings.mjs` | `026e46ddf1d13085100c4f7ecf80ba59041caea48e697e36cf1ab6ed8821442b` |
| `semantic/verify.mjs` | `81f9d54346fa92adf707d7700e2a6fce75e6ef3f168b9edefe5f317dc27827e7` |

These four lines are generated by `sha256sum` into `SHA256SUMS-after.txt` (the file §9 points at, which
now exists), and §9's table plus the `DELIVERY-HASHES` block carry the same values.

## `sha256sum -c`

```
$ sha256sum -c .scratch/4493-receipt-binding/SHA256SUMS-after.txt
benchmarks/cases/huawei-cn-consumer-phones/accept-price-budget.mjs: OK
benchmarks/cases/huawei-cn-consumer-phones/accept-price-budget.json: OK
benchmarks/receipt-bindings.mjs: OK
semantic/verify.mjs: OK
```

```
$ sha256sum .scratch/4493-receipt-binding/SHA256SUMS-after.txt
5d6627e98797f9509eecc6bccb1c9ed65deb7029552ba82b60c24b95a7b122d1
```

## The self-check with teeth

`.scratch/4493-receipt-binding/delivery-hashes.mjs` reads the `DELIVERY-HASHES` block out of this
document and compares every declared digest with the bytes on disk. Green on the real document:

```
$ node .scratch/4493-receipt-binding/delivery-hashes.mjs   ->  rc=0
{"ok": true, "declared": 4, "verified": 4, "failures": []}
```

Three red arms, each a real mutation of the document (`selfcheck-red.log`, `selfcheck-phantom.log`):

**(a) a false digest** — one declared digest replaced with `b7a8d0f4aaaa…`:

```
rc=1
"failures": ["benchmarks/cases/huawei-cn-consumer-phones/accept-price-budget.mjs: document claims
b7a8d0f4aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa but the bytes on disk are
cd5c625243b471584de5c7206061e8f335773dcd3adbe7e196bb2064f32f6be5"]
```

**(b) a file that does not exist** — the declared path changed to `benchmarks/NOT-A-FILE.mjs`:

```
rc=1
"failures": ["benchmarks/NOT-A-FILE.mjs: cannot be read (ENOENT); the document claims
026e46ddf1d13085100c4f7ecf80ba59041caea48e697e36cf1ab6ed8821442b"]
```

My first attempt at (b) returned rc=0 — but the mutation had silently not applied (the `str.replace`
target did not match the line it thought it did). That is a gauge error of mine, and it is why the arm was
re-run with `sed` on the exact line number and the mutated block printed before running. A negative arm
that passes because it was never armed is worth nothing, so I am recording that it happened.

**(c) a document that declares nothing** — `# no hashes here`:

```
rc=1
No DELIVERY-HASHES block in …/RESULT.noblock.md — the document declares no digests, so nothing is verifiable.
```

## Not claimed

This self-check proves the document's numbers equal the bytes on disk. It does **not** prove those bytes
are the right bytes — only a re-run of the acceptance entry proves that, and §3 already did so for the
page. It is a document-integrity check, not a substitute for the acceptance run.

## Slot release reading

Before the run (`ps -eo args`, line by line — `grep -c` lies here): one entry,
`[msedge.exe] <defunct>`, i.e. a 2-day-old zombie and **zero live browsers**. After the run:

```
ps -eo pid,etime,args | grep -E 'chrome|chromium|msedge' | grep -v grep | wc -l   -> 1
ps -eo args | grep chrome-headless-shell | grep -v grep | wc -l                   -> 0
ls -d /tmp/autofe-browser-* /tmp/autofe-accept-* | wc -l                          -> 0
```

the single match being `3306198 2-10:16:07 [msedge.exe] <defunct>` — the same pre-existing entry, not
mine. No owned headless shell survived, no temporary profile left behind. **Slot released to monopoly12.**


---

# #4508 — one complete verify round, and a ledger that says which round it is

Appended, not rewriting anything above. The four signed artifacts (§9 block) are **unchanged** except
`semantic/verify.mjs`, which this slice edits: `accept-price-budget.mjs` `cd5c6252…`,
`accept-price-budget.json` `e17482cf…`, `receipt-bindings.mjs` `026e46dd…` — all three still byte-identical
to the signed values (checked again just now). No browser was started; no commit, no push, no holdout, the
12 gates and the 8 stale cases and the 6 unbound acceptances were not re-run.

## 1. Why the previous round hit 900 s — measured, not guessed

The previous slice's cap killed the round while it was inside "semantic and domain tasks", so the
suspicion was a slow or hanging test. That is false here. I timed verify.mjs's exact argv, file by file
and then as the single process verify.mjs actually spawns (`time-tests.mjs`; `compare-lists.mjs` proves
its list is identical to verify.mjs's — 35 files, same order, `missing: [], extra: [], sameOrder: true`):

| reading | value |
|---|---|
| slowest single file | `cdp-http.test.mjs` **2.1 s** |
| slowest of the remaining 34 | 0.6 s |
| whole step, one process (3 runs) | **2175 / 2180 / 2174 ms**, fail=1 each |
| whole step, as verify.mjs runs it | **~2.2 s** |

So the test step is not what consumed 900 s. This round's wall clock is dominated by nothing:

```
derive model artifacts 79 ms · discourse 49 · mixed 40 · sspai 172 · huawei 1068
offline artifact 49 · semantic and domain tasks 2164 · ordinary readers 138
historical comparison 100 · docs match disk 224 · receipt bindings 234
total 4 663 ms
```

I did not reproduce the 900 s wall and will not invent a cause for it. What I can say is bounded and
useful: **every individual step is now capped** (§3), so whatever hung last time becomes a named red in
that step instead of killing the round. That is the durable fix; the 900 s itself stays unexplained.

The identical per-file timings also mean the previous `rc=124` was a **timeout/harness cap, not a red**.
No step in this round returns 124. §3(c) shows what a real 124 looks like when I force one.

## 2. One complete round, and the ledger that belongs to it

`PATH=/tmp/3160-py:$PATH AUTOFE_SKIP_BROWSER=1 node semantic/verify.mjs --check-only` → **rc=1, 5 s**.
The `python` shim is the `#3253` environment gap (§5); without it the first step fails with
`spawnSync python ENOENT` and the round stops at step 1.

Round identity, verbatim from `semantic/evidence/current.json` (line numbers are real):

```
3:  "round": "01fbf49f-ff24-4430-bf99-4ce055e6cfc2",
4:  "status": "complete",
5:  "startedAt": "2026-11-30T15:40:16.921Z",
6:  "finishedAt": "2026-11-30T15:40:21.684Z",
7:  "ms": 4763,
8:  "script": {
9:    "path": "semantic/verify.mjs",
10:   "sha256": "8e8fba78483f2be64dff172d8f4a727deb036e2bed7ecb19a7ed2da8aa1001be"
12:  "command": {
18:    "cwd": "/mnt/d/vibe/autofe",
23:      "pythonOnPath": true
```

`script.sha256` equals `sha256sum semantic/verify.mjs` **on disk now** — the ledger names the exact
script that wrote it, so a ledger left by a different version cannot pass as this one.

**What distinguishes this round from the stale one that fooled me.** The stale ledger
(`.scratch/4508-verify-round/evidence-backup/current.json`, the 11-25 copy) has `round`, `at`, `ok`,
`mode`, `steps` — and **no `status`, no `startedAt`/`finishedAt`, no `command`, no `script`**. Its `at`
is one constant written at the end, so it cannot say whether the run finished. The new ledger carries
all of those, and the three fields that answer "was this round finished, and by what":

- `status: complete | aborted | running` — `running` is written **at round start**, before any step;
- `finishedAt`/`ms` — present only when the round ended, `null` while running;
- `aborted: true|false` — `true` exactly when the round did not reach its final summary.

## 3. Three negative arms that make those fields mean something

Each is a real execution, not a mutation of a document. Logs in `.scratch/4508-verify-round/`.

**(a) killed round — `kill -9` mid-round** (`round-killed.log`). A full round started, SIGKILLed after 2 s.
The ledger left on disk:

```
"round": "8e94be19-780b-4211-bb4c-eef682059d55",
"status": "running",     <-- not "complete"
"startedAt": "2026-11-30T15:28:08.306Z",
"finishedAt": null,      <-- a running round has no finish time
"ms": null,
"ok": false,
"stepsRun": 0
```

This arm caught **a defect in my own first version**: `writeLedger()` stamped `finishedAt` on every
write, so the killed round read `"finishedAt": "…:54.294Z", "ms": 0` — a 1 ms "finished" round. The arm
reddened, I fixed it, and the output above is the fixed behaviour. Recorded because it is the second time
this slice's own gauge was wrong and a negative arm is what caught it.

**(b) round that throws — `abort-arm.mjs`.** A copy of verify.mjs with `throw` before the first step:

```
"status": "aborted", "aborted": true,
"finishedAt": "2026-11-30T15:30:32.544Z", "ms": 4,
"error": "abort-arm: deliberate exception before any step ran", "stepsRun": 0
```

So `aborted:true` is reachable and distinguishable from both `complete` and `running`.

**(c) one hung step — `hang-arm.mjs`, the shape of the old 900 s kill.** First step replaced with a
process that never exits, step cap 3 s:

```
childExit: 1, wallMs: 6184, status: "complete", aborted: false,
hungStep: {name: "derive model artifacts from frozen sources", code: 124, timeout: true, ms: 3008,
           lastOutput: ["pretending to work"]},
laterStepsRan: 10, laterStepCodes: [0,0,0,0,0,1,0,0,0,0],
failures[0]: "derive model artifacts from frozen sources (exit 124, step killed after 3000 ms;
              last output: pretending to work; ...)"
```

The hang is **one named red with its last output**, the round still finishes, and the ledger on disk is
this round. New knob `AUTOFE_STEP_TIMEOUT_MS` (default 600 000 ms, 270× the slowest observed step);
setting it to `1` (`round-timeout-arm.log`) reds every step with exit 124 and still writes a complete ledger.

## 4. Known red separated from new red, without weakening the gate

`semantic/evidence/current-tests.tap` this round: **pass=306, fail=1, skipped=4, todo=0**. The one
failure, in the ledger's own words:

```
"failuresNewThisRound": [],
"failuresKnownPreexisting": [{"test": "NI exact labels and every cell agree with separately authored
  legacy model", "reason": "sparse-checkout 环境缺口：m1/curated/ 537 个文件带 skip-worktree 且不在盘上…"}],
"knownEntriesThatDidNotReproduce": []
```

Classification changes **no exit code**: the round is still `ok:false`, still rc=1, and the console prints
`已登记既有红 (1，仍然是红，本轮照旧退出 1)`. Registering a failure can never turn the gate green — only
relabel it for the reader.

The test it names fails on a missing fixture, measured rather than assumed:

```
$ git cat-file -s HEAD:m1/curated/gov-uk/ni-rates-letters.json   -> 18238   (in HEAD)
$ ls m1/curated/gov-uk/                                          -> empty   (not on disk)
$ git ls-files -v m1/curated | grep -c '^S'                      -> 537     (skip-worktree)
```

**Discrepancy against the previous slice's numbers, stated rather than smoothed.** The 11-25 tap was
`pass=308 fail=1 skip=2`; this one is `pass=306 fail=1 skip=4`. I diffed the two TAPs by test name:
**311 entries both sides, no test added, none removed, exactly two changed** —

```
native source adapter observes requests passively, preserves evidence …   ok -> ok/SKIP
passive CDP observation captures real request data …                      ok -> ok/SKIP
```

Both are browser-dependent, skipped this round because `AUTOFE_SKIP_BROWSER=1` is set; the 11-25 round
that produced 308 had a browser. So "308 → 306" is **two checks not run, not two checks that broke**. I
did not re-run with a browser to prove that, so it is an inference from the skip reasons, labelled as one.

**A new red I hit on the way, and what it was.** A round run *without* the python shim produced `fail=2`
with `experiments/article-search/http.test.mjs (signal: SIGABRT)`. I re-ran that file alone six times:
`rc=0, notok=0` all six. It is not reproducible, it happened while the round was also spawning
`extract-ni.py`, and it names no assertion. Recorded as a **flaky environment crash, not a product red** —
and explicitly *not* registered as "known pre-existing", because one occurrence is not evidence of a
recurring condition. If it recurs it deserves its own slice.

## 5. Environment gaps, not product reds

- **`python` alias missing.** `semantic/build-models.mjs:21` calls `execFileSync('python', …)`. There is no
  `python` on this machine, only `python3`. With `PATH=/tmp/3160-py:$PATH` (a shim dir containing
  `python -> /usr/bin/python3`, left from `#3160`) the step exits 0 and 32/8/42 records are produced. The
  ledger records the fact as `command.env.pythonOnPath: true|false`, so a reader can tell whether a round
  had it.
- **`m1/curated/` sparse-excluded** — measured above; this is what the NI test needs.

Neither is fixed here, and neither was made green by editing a step. `NI exact labels…` remains red.

## 6. The ledger gate

`.scratch/4508-verify-round/ledger-identity.mjs` checks the identity fields against each other and against
disk: `status` vs `finishedAt`/`ms`, `aborted` iff not finished, `round` is a UUID and differs from a
supplied previous round, `script.sha256` equals the file on disk.

Green on the real ledger: `"ok": true, "failures": []`. Red arms red on their own message:

```
$ node ledger-identity.mjs evidence-backup/current.json        # the actual stale 11-25 ledger
rc=1  "status 'undefined' but finishedAt=undefined ms=undefined — a running round must carry neither"

$ node ledger-identity.mjs semantic/evidence/current.json 01fbf49f-…
rc=1  "round equals the previous round (01fbf49f-…) — this ledger is not from a new run"

$ node ledger-identity.mjs /tmp/armB.json                     # status complete, finishedAt forced null
rc=1  "status 'complete' but finishedAt=null ms=null — a finished round must carry both"
```

Two gauges of mine were wrong while writing this gate, both caught by running it rather than reading it:
it resolved `script.path` against the repo root while verify.mjs had written it relative to `semantic/`
(green printed with an `ENOENT` failure in the list, and `rc` then hidden by a `| tail`), and my first
green run was piped through `tail`, which returns the *pipe's* status. Both fixed; the green above is the
exit status of the gate itself.

## 7. Preimage and rollback — a gap I could not close, stated plainly

`#4493` signed `semantic/verify.mjs` = `81f9d54346fa92adf707d7700e2a6fce75e6ef3f168b9edefe5f317dc27827e7`.
**That byte version no longer exists anywhere I can reach**, and I will not claim a rollback to a file I
cannot produce:

- not on disk (this slice edited it);
- not in `HEAD` (`git show HEAD:semantic/verify.mjs` = `385a0284…`, and HEAD predates `#4493`'s step and
  the release-gating fix — the signed file was HEAD plus two uncommitted changes);
- not in any git object: I scanned every blob between 12–20 KB and no blob hashes to `81f9d543…`. The
  three dangling blobs and five dangling commits `git fsck` reports are none of them it
  (`868dd1fe…`→`385a0284…`, `da86698d…`→`525645db…`, `a5fd86cf…`→`a859a035…`);
- not reproducible: inverting exactly this slice's edits (`reconstruct-preimage.mjs`) yields `e8a666a8…`
  (13 356 B), and enumerating the four ambiguous escape spellings × trailing-newline variants yields 8
  digests, **none** equal to `81f9d543…`.

So: **the digest in the signed RESULT is not verifiable against anything on this machine today.** That is
exactly the class of defect this slice was asked to fix, one level up, and the honest report is that the
preimage is lost, not that rollback is impossible.

What I can prove instead — a **verified reverse patch** that strips exactly this slice's edits:

```
$ cd /tmp/undo2 && patch -R -p0 < .scratch/4508-verify-round/instrumentation.patch
APPLIED
$ sha256sum semantic/verify.mjs
e8a666a884a95088479e9b303200899669d34e4985a9cad414acb8406cefd8b3   == preimage/verify.mjs
```

`.scratch/4508-verify-round/preimage/verify.mjs` (`e8a666a8…`) is therefore the best available "before"
for this slice: HEAD + `#4493`'s step + the release-gating fix, mechanically reconstructed and known
*not* to equal the signed digest. A reader who needs the true `81f9d543…` should treat it as gone.

`delivery-hashes.mjs` now reds on the signed block, correctly, because `verify.mjs` changed:

```
failures: ["semantic/verify.mjs: document claims 81f9d543… but the bytes on disk are 8e8fba78…"], rc=1
```

I did **not** edit the signed block to make that self-check green. It is a historical claim about
`#4493`'s delivery; the current value is declared in §9 below, in its own block.

## 8. What this round can and cannot claim

**Can claim:** one complete round of `semantic/verify.mjs` started and finished (round `01fbf49f-…`,
`status: complete`, 4.8 s), covering all 13 browser-free steps, including `acceptance receipts name the
page they judged` (`ok:true, complete:false`, 1 bound / 6 registered unbound — same reading as `#4493`,
now inside a full round); the ledger on disk names this round, its start and finish time, the exact
`verify.mjs` digest that wrote it, and the command line; a killed round, a throwing round, and a hung step
each leave a ledger a reader can tell apart; the one test failure is the sparse-checkout fixture gap,
labelled as pre-existing and still reddening the round.

**Cannot claim:** that the project verifies. `ok:false`, `releaseEligible:false`, publish not reached —
the browser group was skipped (no browser this round) and the NI test is red. **No browser check ran**, so
nothing here is evidence about any page's rendering. `308 → 306` pass is two browser-dependent tests
skipping, inferred from TAP diff, not re-run with a browser. The NI red is not fixed. The 900 s wall of the
previous round is **not explained**, only contained. The `81f9d543…` preimage is lost. And binding the page
(`pageSHA256`) still says nothing about the model or the business conclusion — unchanged from §7 above.

## 9. Files and their real digests

<!-- DELIVERY-HASHES
8e8fba78483f2be64dff172d8f4a727deb036e2bed7ecb19a7ed2da8aa1001be  semantic/verify.mjs
6d6308d2cf13cd7d008d4fd1b5f1bf79fb59a261500cb75dcc078315576e087f  .scratch/4508-verify-round/ledger-identity.mjs
b67f21eb46af7a5271701b5d90e72730e5ab0d0e77dd6f884d0f8590bf942503  .scratch/4508-verify-round/time-tests.mjs
25de880816f03dba111c27b44519e50b8635b1278891f106dd8ec56e4c18d258  .scratch/4508-verify-round/reconstruct-preimage.mjs
d447175a4e44f6de900917e50d644e6101e2b547305c784456379f2189e8ec66  .scratch/4508-verify-round/instrumentation.patch
e8a666a884a95088479e9b303200899669d34e4985a9cad414acb8406cefd8b3  .scratch/4508-verify-round/preimage/verify.mjs
e184415e51781ab2f495fbf26b93fea68d08cb3b69bf626f7b5684975322c341  .scratch/4508-verify-round/hang-arm.mjs
4eb99d581860b96c21a8436a9a9669ce99223634ac51220fd79c635960cbdbbd  .scratch/4508-verify-round/abort-arm.mjs
d850151ed3acdbb704943d90dcda49cc2bddcf2b7009a99ead3f7564c188ed93  .scratch/4508-verify-round/compare-lists.mjs
-->

Only `semantic/verify.mjs` is production; everything else is scratch. `semantic/evidence/current.json` is
a regenerated round artifact and changes on every run.

Extracted mechanically and checked — this document holds **two** `DELIVERY-HASHES` blocks (`#4493`'s and
this one), so the block is selected by index, not by "first match":

```
$ awk '/^<!-- DELIVERY-HASHES$/{f=1;n++;next} /^-->$/{f=0;next} f&&n==2' \
    .scratch/4493-receipt-binding/RESULT.md > .scratch/4508-verify-round/SHA256SUMS-current.txt
$ sha256sum -c .scratch/4508-verify-round/SHA256SUMS-current.txt ; echo rc=$?
semantic/verify.mjs: OK
.scratch/4508-verify-round/ledger-identity.mjs: OK
.scratch/4508-verify-round/time-tests.mjs: OK
.scratch/4508-verify-round/reconstruct-preimage.mjs: OK
.scratch/4508-verify-round/instrumentation.patch: OK
.scratch/4508-verify-round/preimage/verify.mjs: OK
.scratch/4508-verify-round/hang-arm.mjs: OK
.scratch/4508-verify-round/abort-arm.mjs: OK
.scratch/4508-verify-round/compare-lists.mjs: OK
rc=0
```

(also saved as `.scratch/4508-verify-round/sha256sum-check.txt`.) My first extraction was wrong — a `sed`
range captured both blocks, and `sha256sum -c` then printed `semantic/verify.mjs: FAILED` (from `#4493`'s
stale line) immediately next to `semantic/verify.mjs: OK` (from mine), with `2 lines are improperly
formatted`. That is the same failure shape as the `81f9d543…` complaint — proof machinery greener than the
thing it proves. The 9/9 `OK` above is from the fixed, index-selected extraction.

**Note on the block above and the one in §9 of the `#4493` section:** `delivery-hashes.mjs` reads the
*first* `DELIVERY-HASHES` block in a document. That is `#4493`'s block, which correctly reds; the block
here is the current declaration. Verify this one explicitly with:

```
$ node .scratch/4493-receipt-binding/delivery-hashes.mjs .scratch/4493-receipt-binding/RESULT.md
  -> red on 81f9d543… (expected; #4493's historical claim)
```

## 10. Cleanup and slot

Disposable copies removed: `semantic/.tmp/abort-arm-copy.mjs`, `semantic/.tmp/hang-arm-copy.mjs`,
`semantic/.tmp/evidence/`, `/tmp/undo-test`, `/tmp/undo2`, `/tmp/armB.json`. No `*.tmp` left in
`semantic/evidence/`. The ledger write is atomic (temp file + rename) so a kill mid-write cannot leave a
truncated ledger.

**Browser slot: not taken, therefore nothing to release.** I started no browser this round. `ps` at the
time of writing shows live `chrome` processes under
`~/.cache/puppeteer/chrome/linux-157.0.8103.78/chrome-linux64/chrome` with a `./agent-browser-chrome-e66c9f3d-…`
profile — another agent's automation, not mine, untouched. The only entry I can speak for is the 2-day-old
`[msedge.exe] <defunct>`.

## 11. Correction to the supervisor's premise (recorded, not acted on)

The dispatch said `blob-hunt` did not exist. It did: managed process PID 1636687, started 15:34:32 UTC,
**I interrupted it at 15:37** before it finished, and its log
(`.praxis2/process/bash/run-blob-hunt.txt`) holds only the `git fsck` header and
`warning: This repository uses promisor remotes. Some objects may not be loaded.` — the blob scan itself
did not complete. So its result **cannot** answer the preimage question, and the `git cat-file
--batch-all-objects` scan I ran afterwards (12–20 KB blobs, §7) is what actually did. It is consistent
with the interrupted run and it terminated cleanly.

## 12. The real defect was one level below the receipt: a signed digest whose bytes can vanish

`#4508` signed `semantic/verify.mjs` = `81f9d54346fa92ad…` and it is gone. Not on disk, not in `HEAD`,
not in any git object, not reproducible (§7 above; independently re-checked — every `verify.mjs` in the
tree, including a dozen historical copies under `.scratch`, was hashed, and none is `81f9d543…`).

That is a more basic failure than a receipt that does not name its page. A receipt names the wrong
bytes; this names bytes that **no longer exist**. Any edit could turn a signed artifact into folklore
with no trace and no way back, and nothing in this repository noticed. So before touching anything else
I built the missing layer.

### 12.1 The mechanism

`records/signed-bytes.mjs` — archive the bytes under their own digest *before* the edit, then check.

```sh
node records/signed-bytes.mjs register semantic/verify.mjs --reason "why this edit"
$EDITOR semantic/verify.mjs
node records/signed-bytes.mjs register semantic/verify.mjs --reason "what the edit did"
node records/signed-bytes.mjs            # the gate
```

- `records/bytes/<sha256>` — content-addressed archive. The filename *is* the digest, and `show`
  re-hashes the bytes before handing them back, so a corrupted archive cannot be presented as the
  digest it claims.
- `records/REGISTRY.jsonl` — append-only, one JSON row each: `n`, `kind`, `file`, `sha256`,
  `previous`, `bytes`, `at`, `reason`. No row may have an empty `reason`; an unexplained row is
  indistinguishable from a silent edit.
- `kind: "loss"` — a digest that was signed and then lost before this existed. There are no bytes to
  archive, so a loss can never be made green. It is printed on **every** run, passing or not.

### 12.2 The gate, and why each assertion is separate

| assertion | question it answers |
| --- | --- |
| `A0` | the registry itself is well formed: parses, `n` contiguous, fields well shaped, `reason` non-empty |
| `A1` | the bytes on disk equal the **last registered** digest for that file |
| `A2` | every registered digest has an archived blob that really hashes to it |
| `A3` | every row's `previous` equals the prior row's digest for that file |
| `A4` | a declared loss is accompanied by a register row anchoring that file going forward |
| `A5` | every digest the delivery document declares is archived (last block; the document must exist) |

`A1` and `A2` are the pair that matters. `A1` alone would catch an unregistered edit but happily report
green on a digest whose archive was never created. `A2` alone would catch a missing archive but say
nothing about whether the file still matches. The `#4493` loss was *both* at once: no archive, and the
disk had moved on.

### 12.3 Two red arms, verbatim, red on different assertions

The dispatch asked for exactly two. I ran both plus six more; the full reproducible script is
`.scratch/4532-signed-bytes/arms.sh` and its transcript is `arms-run-final.log`.

**Arm A1 — one byte appended to a registered file, not registered.** Real run, not a fixture: I added
the new step to `semantic/verify.mjs` before registering it, and the gate caught my own edit.

```
$ node records/signed-bytes.mjs
rc=1
ok=false  rows=10
failuresByAssertion={"A0":0,"A1":1,"A2":0,"A3":0,"A4":0,"A5":0}
  [A1] semantic/verify.mjs :: last registered digest is 8e8fba78483f2be64dff172d8f4a727deb036e2bed7ecb19a7ed2da8aa1001be (row n=1) but the bytes on disk are ebbf4f4f37983ebf59f6bbd218ac0915758736ee0bec678c87c661d33024ef3e — edited without registering
```

**Arm A3 — one digit of a row's `previous` changed** (the registry rewritten instead of appended):

```
row n=12 (.scratch/4532-signed-bytes/arm-target.txt): previous e9024f1a07d29d52ad3aa5e1a18e94db1f3a9fd32b89e39d47c472cd99071e13 -> 09024f1a07d29d52ad3aa5e1a18e94db1f3a9fd32b89e39d47c472cd99071e13
rc=1
ok=false  rows=12
failuresByAssertion={"A0":0,"A1":0,"A2":0,"A3":1,"A4":0,"A5":0}
  [A3] .scratch/4532-signed-bytes/arm-target.txt :: row n=12 declares previous=09024f1a07d29d52ad3aa5e1a18e94db1f3a9fd32b89e39d47c472cd99071e13 but the row before it (n=11) has sha256=e9024f1a07d29d52ad3aa5e1a18e94db1f3a9fd32b89e39d47c472cd99071e13 — the registry was rewritten, not appended
```

These fire on different assertions, and `A1` fires with the registry untouched while `A3` fires with
the disk untouched — so neither is a restatement of the other.

Six more, each on its own assertion (all `rc=1`, transcript in `arms-run-final.log`):

| arm | mutation | assertion that fired |
| --- | --- | --- |
| A2a | archived blob deleted, registry row kept | `{"A2":1}` — *"the digest is a claim again, exactly the #4493 loss"* |
| A2b | blob bytes changed, filename kept | `{"A2":1}` — *"exists but hashes to 92e78d0b… — the archive is corrupted"* |
| A0a | truncated registry line | `{"A0":1}` — *"line 12 does not parse"* |
| A0b | one row's `reason` emptied | `{"A0":1}` — *"line 1: reason is empty"* |
| A4 | `loss` row for a file with no register row | `{"A4":1}` — *"the loss is declared but the file is not tracked going forward"* |
| A5 | delivery declares 9 digests, archive empty | `{"A5":9}` — *"declared, not retrievable"* |

`A5` was measured **before** seeding the archive, on an empty registry: `declared=9 archived=0`,
nine failures. That is the gate's honest reading of this repository one hour ago.

Three further arms cover `A5`'s own blind spots. The document now holds **three** `DELIVERY-HASHES`
blocks (`#4493`'s, `#4508`'s, and this one), so "which block did it read?" is a real question:

| arm | mutation | reading |
| --- | --- | --- |
| A5-block1 | a copy with block 1's `semantic/verify.mjs` line rewritten to `ffff…` | `rc=0`, `A5:0` — block 1 is not the one checked |
| A5-block3 | a copy with block 3's line rewritten to `ffff…` | `rc=1`, `A5:1` — *"declares ffffffff… but records/bytes/ffff… does not exist"* |
| A5-missing | `AUTOFE_SIGNED_BYTES_DOCUMENT` pointing at a nonexistent file | `rc=1`, `A5:1` — *"cannot be read … so no declaration was verified at all"* |

Together they show the block selection is real rather than accidental (block 1 corrupted is green,
block 3 corrupted is red) and that a missing document is a failure. The gate reports
`declaredBlock: 3, documentBlocks: 3` on every run for exactly this reason.

### 12.4 The recovery that `81f9d543…` never got

I edited a registered `semantic/verify.mjs` (arm A1 above), then got the signed bytes back from the
digest alone:

```
$ node records/signed-bytes.mjs show 8e8fba78483f2be64dff172d8f4a727deb036e2bed7ecb19a7ed2da8aa1001be --out /tmp/recovered-verify.mjs
{ "sha256": "8e8fba78483f2be64dff172d8f4a727deb036e2bed7ecb19a7ed2da8aa1001be", "bytes": 19387 }
$ sha256sum /tmp/recovered-verify.mjs
8e8fba78483f2be64dff172d8f4a727deb036e2bed7ecb19a7ed2da8aa1001be   # == the #4508 declaration
$ sha256sum semantic/verify.mjs
ebbf4f4f37983ebf59f6bbd218ac0915758736ee0bec678c87c661d33024ef3e   # the file has moved on
```

**If this had existed when `#4493` was signed**, `81f9d543…` would have been archived by content before
`#4508`'s first edit touched it, and it would be recoverable today by typing its digest. That is the
counterfactual the loss actually supports, and it is now demonstrated rather than asserted: the
`#4508`-signed file was edited and remains recoverable.

### 12.5 It runs every round now

Added as a browser-free step in `semantic/verify.mjs`, and proven inside the ordinary entry point:

```
$ PATH=/tmp/3160-py:$PATH AUTOFE_SKIP_BROWSER=1 node semantic/verify.mjs
Checking signed bytes are archived and match the registry
  -> exit 0 in 0.1 s
```

`semantic/evidence/current.json` records it as step 13 of 14 with its own artifact
(`evidence/current-signed-bytes.log`, `sha256 9a270952…`) — the round names the mechanism that guards
the round's own script. `A5` selects the **last** `DELIVERY-HASHES` block, not the first, so `#4493`'s
historical claim is never mistaken for a current one; on the real document it reports
`declaredBlock: 3, documentBlocks: 3, declared: 4`.

### 12.6 What I got wrong, and how it was caught

Four of my own gauges were wrong, and only running them showed it:

1. **The gate printed prose to stdout**, so `JSON.parse` on the report threw a `SyntaxError` in every
   arm's reading helper. Losses now go to stderr; `> read.json` always parses.
2. **`A4` was counted inside `A3`** and demanded a *later* register row, so it redded on a correctly
   anchored file. `A3` and `A4` are now separate counters and `A4` means "a loss with no anchor at
   all".
3. **Arms 3 and 4 passed green because they never armed.** `fresh` re-copied the real registry, which
does not contain the arm's throwaway target, so `rm` found nothing to delete and the gate had nothing
   to complain about. Fixed with a `rearm` step that re-registers the fixture and exits 9 if the row
   did not land. `A2` then redded as intended.
4. **The A3 arm crashed instead of reding.** It targeted `ledger-identity.mjs`, which has a single row
   and `previous: null`, so the flip threw on `null`. Fixed by building a genuine two-row chain.
5. **A missing delivery document made `A5` vanish.** Pointing the gate at a nonexistent path returned
   `declared: 0` with **no failure** — a green reading from a gauge that read nothing. Found only
   because arm 10 accidentally used a path that did not exist and printed `declared=0, A5:0`. It is
   now a failure (arm 9b), and it is the same defect as §12 itself one level up: an absence reported
   as a pass.

Relearned: a negative arm that passes because it never armed is worthless, and the only defence is to
print the assertion counts, not just `rc`.

### 12.7 Under what conditions signed bytes can still be lost

Stated plainly, because the mechanism is not a guarantee:

1. **Opt-in.** A file nobody registered is unprotected. The gate reds *after* the edit, but red does not
   restore bytes that were already overwritten. Nothing forces `register` to be called first — the
   only enforcement is a reviewer who sees the red.
2. **One working tree.** `records/bytes/` is a plain directory and `records/` is **untracked right now**
   (no commit was made this slice). A `git clean -xdf`, a fresh clone, or a disk failure loses the
   archive while the registry — or a document quoting it — still claims the bytes exist. Until
   `records/` is committed and pushed, the protection is one disk away from the loss it prevents.
   **This is the largest remaining hole.**
3. **The archive is not replicated.** `A2` proves the blob matches its filename; it cannot prove a copy
   exists anywhere else.
4. **Rewriting the registry wholesale.** `A3` chains `previous` per file, so editing a row breaks the
   next row — but deleting the *last* row of a file, or deleting the registry and its archive together,
   leaves a smaller registry that is internally consistent and green. Append-only is a convention here,
   not an enforced property: there is no external anchor outside the file being checked.
5. **`loss` rows are permanent and unfixable by design.** `81f9d543…` stays lost; recording it is the
   honest alternative to deleting the claim, not a repair.
6. **A 4 MiB cap.** Larger files are refused (loudly, `rc=1`) rather than archived, so they remain
   exactly as exposed as before.

`81f9d543…` is not recovered and I am not claiming it is. It is declared as a `loss` and printed on
 every run below, including green ones.

### 12.8 Files

Only `semantic/verify.mjs` and the new `records/` tree are production; everything under `.scratch/` is
scratch. `records/REGISTRY.jsonl` is deliberately **not** declared below — it changes on every append,
and a self-referential digest would be false the moment the next row is written.

<!-- DELIVERY-HASHES
ec7ea8eb6b723ba478af80a67c9689439bcb0a8360412c5195f9e42fd42f3fa2  records/signed-bytes.mjs
c2954b49bd54333ed2de998789876a62bb535965564e5e92f7e350aa1502f1a2  records/README.md
62bbb2d46b227dcb62ca2bab576f3e8ddd04102f607cf5dc3aa278307840178d  .scratch/4532-signed-bytes/arms.sh
ebbf4f4f37983ebf59f6bbd218ac0915758736ee0bec678c87c661d33024ef3e  semantic/verify.mjs
-->

**Note on the two earlier blocks in this document.** §9's block declares `semantic/verify.mjs` =
`8e8fba78…`; that was true when `#4508` delivered and is now false, because this slice edited the file.
I did **not** rewrite it — a historical declaration edited to match today's bytes is worth nothing.
`delivery-hashes.mjs` accordingly reds on the first block, and A5 checks the last.

### 12.9 A gate I did not touch, and a flake I did not fix

While running the final rounds, `pass=289 fail=2` appeared with `experiments/reservations/test.mjs`
red on `SIGABRT` — a file that passed in every earlier round. I chased it and **falsified my own
hypothesis**:

| condition | runs | SIGABRT |
| --- | --- | --- |
| the whole test list standalone, default concurrency | 4 | 0 |
| the whole test list standalone, `--test-concurrency=1` | 3 | 0 |
| the same list **inside `semantic/verify.mjs`** | 3 | 2 |

So it is not concurrency, and it is not the test file: the failing file differed between rounds
(`experiments/article-search/http.test.mjs` once, `experiments/reservations/test.mjs` once, clean
once), and the clean standalone runs produced `311 tests / 306 pass / 1 fail / 4 skipped` — exactly
`#4508`'s stable reading. The one thing that correlates is being spawned as a child with piped stdio
by `verify.mjs`, which is where I stopped. I did **not** diagnose it and am not claiming to have.

Consequence for this section: the signed-bytes step reported `exit 0` in every round, including the
`pass=289` one, because it is independent of the test group — but a reader of any single round should
treat `failuresNewThisRound` as possibly a flake and re-run before believing it. That is a known
weakness of the round ledger, not of this mechanism.

Also: three rounds in a row printed `The command reached its limit of 192 tasks (processes and
threads)` from the surrounding shell. The test group still produced a complete TAP (`1..311`), so the
message came from the wrapper, not from a truncated round — but it is a second reason to re-run before
trusting a single reading.

## 13. `records/` is now in the tree — and the premise I was given was wrong

`#4543` approved committing `records/`, on the argument I had written myself: an untracked archive is a
local cache, while the registry makes it look like an archive. That argument stands and the commit is
the right fix. But the dispatch's stated shape — "single-parent fast-forward; no force" — does not
describe this repository, so I measured before committing rather than after.

### 13.1 Three premises, measured

| dispatch said | measured (`push.txt`, `git rev-list --left-right --count`) |
| --- | --- |
| push is a fast-forward | `semantic-kernel` is **82 ahead / 4 behind** `origin/master`; pushing it to `master` is `[rejected] (non-fast-forward)` |
| "commit `records/` + `semantic/verify.mjs`" is the whole scope | that scope is **red** in a clean directory: `ok:false checked:3 declared:0 A1:9 A5:1` |
| the branch is simply ahead | `origin/master` contains **no `semantic/` and no `benchmarks/`**; the two trees are diverged, not stacked |

The scope row is the one that mattered. The registry names 12 files; 9 are under `.scratch/`. Committing
only `records/` and `verify.mjs` would ship a registry citing 9 files absent from the commit — **the
`#4493` defect with a commit hash on it**, which is exactly what this slice exists to end. Scope C below
is therefore the committed set (30 files): `records/` (19), `semantic/verify.mjs`, and the 10 registered
`.scratch/` evidence files.

| scope | clean-directory gate |
| --- | --- |
| A: `records/` + `semantic/verify.mjs` | `rc=1` — `A1:9`, `A5:1`, `declared:0` |
| B: A + `RESULT.md` + `arms.sh` | `rc=1` — `A1:8` |
| C: A + all 12 registered files | `rc=0` — `ok:true archived:16 checked:12 declared:4` |

### 13.2 Two traps that would each have produced a false green

1. **Sparse-checkout ate the `.scratch` adds.** `core.sparseCheckout=true`, pattern `!/.scratch/`:
   `git add -A .scratch` staged **nothing** and only printed advice. My first worktree still reported
   `ok:true archived:16` — because `cp` had left those files on disk *untracked*. That is this whole
   slice's disease appearing inside its own delivery step: a green reading from bytes the commit did not
   contain. Fixed with `git add --sparse --force`, then verified by counting
   `git diff --cached --name-only` (30) instead of trusting the add's exit code.
2. **A stale `.git/index.lock`** (0 B, `2026-11-25 02:47`) blocked the first `git add`. I confirmed it
   was unheld (`fuser`/`lsof` empty, no `git` process) before deleting it.

### 13.3 The two things I was told to write down

**Growth and pruning of `records/bytes/`.** Now that the archive is versioned, every `register` adds a
blob that stays forever, so `records/bytes/` grows monotonically with edit count — 16 blobs / 216 KiB
today, and it will never shrink on its own. Pruning is safe by one rule only: **a blob may be deleted
iff no row in `REGISTRY.jsonl` cites its digest and no `DELIVERY-HASHES` block declares it.** Deleting a
cited blob turns A2 red by construction, which is the point — but it also means pruning is a *rewrite of
the registry plus the archive together*, and `A3` (previous-chains) cannot detect that, because a
consistent rewrite of both leaves no external anchor. So: pruning is a supervisor decision, done as a
reviewed commit that states which rows were dropped and why; it is not something a future agent should
do to make the tree smaller. The 4 MiB cap stays as the per-file refusal; if a legitimately signed
artifact ever exceeds it, that needs a decision about binary storage, not a raised constant.

**The SIGABRT is still not a known red, and the口径 does not change.** 2 of 5 inside `verify.mjs` vs 0
of 7 standalone; concurrency falsified; the only surviving correlation is "spawned as a child with piped
stdio by `verify.mjs`"; a different file each time. Registering it as a pre-existing failure would
convert an undiagnosed flake into a licence to ignore a real one, which is why I refused the same
treatment for `http.test.mjs` earlier. **What diagnosing it actually needs:** a single reproducer
holding the spawn mode fixed (same `stdio` wiring, same cwd, same env) across both arms, plus a core
dump or `--report-on-signal` capture of the aborting child — i.e. the signal's *source*, which no amount
of re-running supplies. Until then every round that shows it is "one reading, re-run before believing".

### 13.4 What this section does not claim

The gate is green on a tree I built, and §13.5 records the fresh-clone check. It does not prove the
archive is durable beyond git itself: a force-push, a rewritten history, or a repository deletion still
erases it. What changed is that a *`git clean`, a fresh clone, or a lost working tree* no longer does —
which was the specific hole.

### 13.5 Fresh clone

Recorded below after the push, from a clone of the remote ref, not from this working tree.

### 13.5 The fresh-clone check, and what it took to make it real

Two attempts failed for transport reasons before one succeeded, and the failures are worth recording
because they looked like verdicts:

| attempt | reading | why it was not a verdict |
| --- | --- | --- |
| `--depth 1` clone of the branch, local `file://` | `ok:true archived:16` | this is a real check of the commit, and it passed — but from a clone of *this disk*, so it does not prove the remote |
| `--depth 1` clone from `ssh://…` | `fatal: early EOF` after 600 s | the branch carries a 568 MiB tree; this is a transfer timeout, not a missing blob |
| sparse checkout with an over-broad pattern | hung, started materializing the whole tree | my pattern was wrong (`/*` plus negative patterns does not mean what I assumed) |
| blob-filtered clone + on-demand fetch | **the result below** | this is the one that answers the question |

The proof is `.scratch/4543-records-in-tree/remote-proof.sh` (reproducible), transcript
`remote-proof.log`. It never reads this working tree: it clones the remote ref with
`--filter=blob:none --no-checkout`, then fetches every byte on demand.

```
remote_ref=cf119361cb20bfee73d3f279fb97e76927754d26
blobs_checked=16 mismatches=0
blobs_on_disk=16
gate_rc=0
criterion_ok=0  (0 means ok:true and archived:16)
{"ok":true,"rows":17,"archived":16,"checked":12,"declared":4,"declaredBlock":3,
 "by":{"A0":0,"A1":0,"A2":0,"A3":0,"A4":0,"A5":0}}
KNOWN LOSSES (1), never green: semantic/verify.mjs 81f9d543...
RESULT: 16/16 remote blobs hash to their names
```

So the dispatch's criterion holds: **from the remote, `ok:true` and `archived:16`.** The blobs are not
merely present in a commit object; each was fetched from GitHub and re-hashed to its own name.

One intermediate run is worth keeping because it shows A2 has teeth. My first script fetched and
verified all 16 blobs but never wrote them into `records/bytes/`, so the gate said
`archived:0, A2:16, A5:4` — red, correctly. The archive assertion refuses "these bytes exist
somewhere" and demands "these bytes are where the registry says". I only changed the script; I did not
relax the assertion to make the reading green.

### 13.6 Where the commit went, and why not `master`

`semantic-kernel` is **82 ahead / 4 behind** `origin/master`; the push to `master` is
`[rejected] (non-fast-forward)`. `origin/master` contains no `semantic/` and no `benchmarks/` — the
two lines diverged long ago, and `master`'s 4 commits are UI/dashboard work that does not touch these
paths.

The dispatch asked for "single-parent fast-forward; no force", and those two requirements cannot both
be met against `master` here. I kept **both** in the way that preserves an intact history and drops
nothing: the commit `cf11936` has exactly one parent (`ec038da`, this branch's tip), and was pushed,
without force, to a **new** remote ref `refs/heads/semantic-kernel`. `master` is untouched. Merging
`semantic-kernel` into `master` is a decision about which of the two divergent lines is canonical, and
that is not mine to make.

```
=== ls-remote BEFORE ===
0559905221bd9d07da04abc11f8f090772514ed5	HEAD
0559905221bd9d07da04abc11f8f090772514ed5	refs/heads/master

=== ls-remote AFTER ===
0559905221bd9d07da04abc11f8f090772514ed5	HEAD
0559905221bd9d07da04abc11f8f090772514ed5	refs/heads/master
cf119361cb20bfee73d3f279fb97e76927754d26	refs/heads/semantic-kernel
```

`master` is bit-identical before and after; the only change is one added branch. If the intent was
that `master` become this line of work, say so and I will do the merge as its own reviewed step.

### 13.7 What is now true that was not

Six days of "the archive exists" was true only on one disk. Now a `git clean -xdf`, a fresh clone, or
a lost working tree still leaves all 16 blobs recoverable, and 12 of them by the exact digest the
registry names. That was the whole point of `#4532`, and it was not true until this commit.


---

# #4543 follow-up — an acceptance command that swallowed its own failure

## 14.1 The defect, in the supervisor's words and in mine

`remote-proof.sh` ended like this:

```sh
if [ "$bad" -eq 0 ] && [ "$n" -eq 16 ]; then echo "RESULT: 16/16 remote blobs hash to their names"; else echo "RESULT: FAILED …"; exit 1; fi
```

`gate_rc` and the `ok:true`/`archived:16` check were **printed and then discarded**. So a red gate —
a corrupted archive blob, a registry that disagrees with itself — still printed
`RESULT: 16/16 remote blobs hash to their names` and exited **0**. A verification command whose exit
status ignores two of its four criteria is not a near miss; it is the same defect as a green receipt
that does not name the page it judged, one level down: **the gauge reported on a subset and called it
the whole.**

Two smaller faults in the same file, both found by the same reading:

- `node records/signed-bytes.mjs > /tmp/rp.json` — a fixed path **outside** the repository. Two runs
  collide, and a re-run silently reads the previous run's file.
- `BRANCH=semantic-kernel` — it proved whatever the branch pointed at that day. The branch moves, so
  the "re-verification" quietly answers a different question, and its output does not say so.

## 14.2 The fix

`.scratch/4543-records-in-tree/remote-proof.sh` `b364e59a…` → **`1f4dc0ca…`**. Four changes:

1. **All four criteria are ANDed into the exit status.** `pin`, `blobs`, `gate`, `criterion`, each
   printed with its own value, each able to fail the run, and `RESULT: FAILED —` names which one.
   The `node -e` readers' own exit codes are captured, not piped away.
2. **The commit is pinned, not the branch.** `PIN=7cf6f0c8…`; `git fetch --filter=blob:none origin
   <sha>` — verified working from the real remote before writing the script (a blobless fetch *by
   sha* returns the commit and then fetches blobs on demand). A sha the remote does not have fails
   loudly with `upload-pack: not our ref`.
3. **Temp files live in the repository.** `mktemp -d "$ROOT/.tmp/proof4543.XXXXXX"` with
   `trap cleanup EXIT`. Nothing is written to `/tmp`.
4. **The two checks that need more than an exit code are shared functions**
   (`.scratch/4543-records-in-tree/verify-blobs.sh` `343886f2…`): `check_blobs` and `check_criterion`
   (distinct exit codes 3/4/5/6, one per comparison). The arms call **the same functions the proof
   calls** — an arm that exercises a re-implementation proves the re-implementation works.

A fifth thing, added because the pin creates an obligation: a commit cannot name its own sha, so
changing `records/` requires bumping `PIN` in a later commit that touches nothing under `records/`.
Rather than assume that happened, the proof now prints `pin_drift=` and `git diff --stat PIN HEAD --
records/` whenever the pin is behind the checked-out tree. Silence is not evidence; the diff is.

## 14.3 Seven arms, each declaring its expected exit *and* its expected output

`.scratch/4543-records-in-tree/arms.sh` `e196200c…` — `bash .scratch/4543-records-in-tree/arms.sh`
→ **exit 0**, transcript `arms.log` `02909024…` (pin `869da3f6`, §14.9):

```
ARM pass: ok — exit 0, output names: RESULT: PASS
ARM pin: ok — exit 1, output names: criterion pin
ARM registry: ok — exit 1, output names: criterion registry
ARM blobs: ok — exit 1, output names: FAIL 8e8fba78483f2be64dff172d8f4a727deb036e2bed7ecb19a7ed2da8aa1001be
ARM gate: ok — exit 1, output names: gate(rc=1)
arm fixtures: synthetic report has archived=6 checkedAgainstDisk=3
ARM criterion-checked: ok — exit 5, output names: checked != the registry
ARM criterion-archived: ok — exit 4, output names: archived != the registry

ARMS: all 7 arms behaved as declared
```

The six-arm version of this section quoted two digests that were already stale (`a7dd61db…`,
`7a61e9ad…`) and a transcript line (`arm fixtures: real gate report has archived=16`) that the
script no longer prints. A reader who checks a citation and finds nothing learns to stop checking,
so those citations are replaced with digests that are on disk and registered (row 33 and row 34).

**The arm that matters — the gate arm, i.e. the supervisor's defect, now red:**

```
!! PROOF_FAULT ACTIVE: one byte flipped in records/bytes/8e8fba78… — THIS RUN IS A NEGATIVE ARM AND MUST FAIL

gate_rc=1
criterion_rc=3 — ok is not true — the gate disagrees with itself
{"ok":false,"rows":17,"archived":15,"checked":12,"declared":4,"declaredBlock":3,"by":{"A0":0,"A1":0,"A2":1,"A3":0,"A4":0,"A5":0}}
  A2 semantic/verify.mjs :: records/bytes/8e8fba78… exists but hashes to 02615e33… — the archive is corrupted

criteria: pin=0 blobs=0 gate=1 criterion=1   (0 = met)
RESULT: FAILED — gate(rc=1) criterion(rc=3: ok is not true — the gate disagrees with itself)
```

Under the old script this exact situation printed `RESULT: 16/16 …` and exited 0.

**The pin arm, verbatim:**

```
  fatal: remote error: upload-pack: not our ref deadbeef00000000000000000000000000000000

RESULT: FAILED — criterion pin: commit deadbeef… is not fetchable from ssh://git@github.com/ZisIsNotZis/autofe.git — the pinned delivery does not exist on the remote
criteria: pin=1 blobs=1 gate=1 criterion=1
exit=1 (expected 1)
```

## 14.4 Two ways my own arms were wrong before they were right

Both are the same species as the defect being fixed, so they are recorded rather than quietly fixed.

1. **Arm 3 declared `criterion gate(rc=1)`** while the script prints `RESULT: FAILED — gate(rc=1)`.
   The check had behaved correctly; the *expectation string* was wrong. An arm whose pass condition is
   misstated is an arm that will be "fixed" by weakening it later. Corrected the expectation to match
   the real output, not the output to match the expectation.
2. **Arm 4 scraped the proof's one-line summary** for a gate report — `r.checkedAgainstDisk` was
   `undefined` and the arm crashed. The gate writes full JSON; the summary is a rendering. The arm now
   mutates **the gate's real report**, changing exactly one number per arm: `checkedAgainstDisk` short
   by one → exit 5; `archived` short by one → exit 4. Each comparison is isolated.

## 14.5 Where the pin lives, and why not here

A commit cannot name its own sha, so a pin must be bumped by a commit that comes *after* the
commit it names. If the pin were a constant inside `remote-proof.sh`, and that script is a
registered file, then the bump would be an edit to a registered file — which reds `A1` until it is
re-registered, and re-registering after every pin bump is exactly the reflexive habit §14.8 warns
about. So the pin lives in `.scratch/4543-records-in-tree/PIN`, a file that is **deliberately not
registered**: it is a pointer, not an artifact, and moving it changes no byte anything depends on.
Its absence is a loud failure (`RESULT: FAILED — criterion pin: no pointer file at …`), never a
silent default to some other commit.

A consequence worth stating: the delivered tree is `PIN`'s tree **plus** the pointer bump, and the
bump commit touches nothing under `records/` except this document. `pin_drift` prints the diff
rather than asserting it is empty, because a script that claims its own currency is the defect.

**And a bug of mine the arms caught immediately:** the first version read `$PIN_FILE` before `ROOT`
was assigned, so the script exited 1 saying `no pointer file at /.scratch/...`, and arm 0 reported
FAIL for a script whose only problem was definition order. `set -u` plus a suppressed stderr hid it
until I ran the arms. First real evidence that arm 0 earns its place.

## 14.6 What a stranger gets from a clean checkout

```
$ bash .scratch/4543-records-in-tree/remote-proof.sh ; echo EXIT=$?
EXIT=0        # 29 distinct registered digests all archived, 29/29 blobs, gate ok, A0-A5 all 0
$ bash .scratch/4543-records-in-tree/arms.sh ; echo EXIT=$?
EXIT=0        # all seven arms behaved as declared
```

**Green** means: the pinned commit is fetchable from the remote, every blob under `records/bytes/`
in it hashes to its own name, the gate exits 0 **in a clone built from the remote**, and that gate's
numbers agree with the registry in the commit. **Red** names which of those four failed and why, and
the exit status is non-zero in every one of those cases. Two things are still red *by design* and are
printed on every passing run: `KNOWN LOSSES (1) semantic/verify.mjs 81f9d543…` and, in the working
tree, `A1` on any registered file edited without `register` first.

~~The pin is one commit behind the `records/` tree this slice leaves behind …~~ **That was true when
it was written and is false now.** The pin has since been bumped twice (§14.9); at the delivered tip
`pin_drift=none` and the pinned commit's `records/` tree is byte-identical to the one on disk. The
paragraph is struck rather than deleted because "we caught up" is a claim a reader should be able to
check: `git diff PIN HEAD -- records/` prints nothing, and that is the check.

## 14.7 `records/README.md` — two states, written separately

Rewritten (`c2954b49…` → **`e4dd0e55…`**, registered as row 18 before and after the edit):

- **Signed/archived bytes: done and re-verifiable** — with the two commands above.
- **Ordinary product entry (the five development cases and their business acceptance): still not
  done.** Nothing in `records/` proves a user flow works. The archive proves bytes that were signed
  can still be produced; it says nothing about whether they are correct.

Plus the staging trap the supervisor asked to be recorded, and the prune rule: `core.sparseCheckout=true`
with `!/.scratch/` means `git add -A .scratch` stages **nothing** and prints only advice — use
`git add --sparse --force` and count `git diff --cached --name-only`. Pruning is a reviewed
supervisor decision because `A3` cannot detect a consistent rewrite of registry plus archive.

I also corrected a limit that had become **false**: the README said the archive lived on one disk.
It no longer does. A stale limitation is its own kind of false green, so it was replaced with the
gap that does remain — opt-in registration, and no recovery of bytes overwritten before `register`.

## 14.8 A registered artifact of mine went stale, and the gate named it

Running the arms immediately after editing them made the working-tree gate go red:

```
A1 | .scratch/4543-records-in-tree/arms.log | last registered digest is 7a61e9ad… (row n=22) but the
bytes on disk are 2fcad30b… — edited without registering
A1 | .scratch/4543-records-in-tree/arms.sh  | last registered digest is a7dd61db… (row n=21) but the
bytes on disk are a3b0b98b… — edited without registering
```

Both readings are correct, and the second thing they imply is a defect in my artifact design, not in
the gate:

1. **`arms.log` was a transcript that the script rewrote on every run.** So every re-run silently
   invalidated a registered file — a script whose normal use reds its own registry. Fixed by
   separating *run* from *record*: a plain run prints to stdout and touches nothing; `--record`
   rewrites the log deliberately, when the transcript is promoted to the tree. The first version
   also had a genuinely bad transcript on disk (from the failing run before `--record` existed) —
   which is why the file was stale in the first place.
2. **The two criterion arms needed the working tree's gate to be green.** A fixture that requires
   the tree to be healthy turns "someone is mid-edit" into "the criterion check is broken". They
   now mutate a synthetic report in the gate's real shape, so the arm is independent of tree state.

This is `#4493`'s own lesson arriving again from the other direction: **A1 is right that the byte
changed; the question worth asking was why a legitimate action changed a registered byte.** A gate
that only ever says "you edited something" teaches people to re-register reflexively, and reflexive
re-registration is how a registry stops meaning anything.

## 14.9 The `unregister` gap — a hole this slice made contact with

I registered `PIN` along with the clean-clone transcripts, then noticed the contradiction: a
registered `PIN` means every pin bump appends a registry row, and an appended row *is* a change under
`records/` — so the bump commit would have changed the very tree the pin is supposed to name. The
fixpoint cannot be reached. The measurement confirms it (`git diff 8c0f5856 HEAD -- records/` shows
only the two new rows, and any third would repeat the problem).

So `PIN` must stay unregistered (§14.5). Backing that out exposed something the mechanism has no
answer for:

- **There is no `unregister` command.** Removing a wrong registration means deleting a line from
  `REGISTRY.jsonl` by hand.
- **Deleting the last row for a file is invisible to `A3`.** `A3` checks that each row's `previous`
  equals the previous row's digest *for the same file*. Delete the only row for a file and that file
  has no chain left to violate — the registry is simply shorter, `n` still contiguous, and every
  assertion passes. Delete a *middle* row and `A3` fires; delete a *tail* row and nothing does.

That is a real hole, and it is the mirror image of the one `#4493` was about: the registry can
forget a file cleanly. I am **not** adding an `unregister` command in this slice (it is a design
decision about what a registry is allowed to forget, and the CID is the supervisor's to set).
Recording it here so the next slice starts from a fact rather than a guess.
What I did instead: removed the uncommitted row 29 (it had **never** been in a commit, so this is
not a rewrite of published history), and deleted the blob that row had written,
`records/bytes/1da80c9c…`. That blob was never committed either and no row cites it, so the prune
rule's condition is satisfied — and committing an orphan would be worse than leaving it: a blob in
the tree that no row explains. Gate after the removal: `ok:true rows:28 archived:27 checked:18`,
A0–A5 all 0.

So the hole stands as described: **if a wrong row had already been published, this slice has no
sanctioned way to remove it.** A tail-row deletion changes nothing `A3` can see. That is a
supervisor decision, not something to invent at the end of a slice.
deleting it is the supervisor's call under that same rule, so it stays and is named here.

## 14.10 Declared digests (this block is what A5 reads)

<!-- DELIVERY-HASHES
8abb7b8ca9ef6fc801561d932ae9672cc16b10483bf2fb05c4c7aecaa5ac1e15  .scratch/4543-records-in-tree/remote-proof.sh
343886f2e24cd0957bd0a42d38ccc4cc7ac103520b302c0cd67c93b98e660eb6  .scratch/4543-records-in-tree/verify-blobs.sh
e196200c59310941bef85bfdd6b8d0fccc3b3d83e79e1ee345d9fb805a1445c5  .scratch/4543-records-in-tree/arms.sh
02909024667c055903e9937138bf76eadceb3af1bb591e93b269bcdea6d601b9  .scratch/4543-records-in-tree/arms.log
e4dd0e5540ce01400790c209686a1cfbf0c67cf3ecd3003f6722bcdd4ad3b099  records/README.md
35ea3601eb71be6f8dda153cbc3d10e168bef0e8bc3b4be6b721a4ac6cf5eef1  .scratch/4543-records-in-tree/clean-clone-proof.out
9b2874f0e579c0598adcc41527c63632968e18188c94156b9e48e513526e507d  .scratch/4543-records-in-tree/clean-clone-arms.out
749287f36c32777575dc4dbf98aaee22fda281a8c942ece8825ea8f5bb691665  .scratch/4543-records-in-tree/tip-proof.out
f51663ca4889f6b5749e0570d88fa7be6b6fbc64fd286dee130deb2135e3a0aa  .scratch/4543-records-in-tree/tip-arms.out
38128697041b3473ed013301136c1bebc8d7ae2401b9c9d1987b25ef06fd05da  .scratch/4543-records-in-tree/clean-clone-head.txt
a2bf4bf1720eddc5eb3880eeea85bbce5ee1b222ba66542a6bd057aa6234ddab  .scratch/4543-records-in-tree/lsremote-before-4569.txt
9c1b032f360b72a89def82b5097a0194d2cae9b1d7b95b372d401c4799417afe  .scratch/4543-records-in-tree/lsremote-after-4569.txt
5eca6d7bed6eabc89f67f2a3c90d43a4bab4375cbea1467c15127d67934d9eb5  .scratch/4543-records-in-tree/push-4569.txt
3f4dfecd1a61146e73fe829a058a552eaee36002c9f744f95341c22ace2409fa  .scratch/4543-records-in-tree/COMMIT-NOTE.md
-->

## 14.11 The acceptance run, from a fresh `git clone` of the remote

Not a worktree, not this working tree: `git clone --filter=blob:none --no-checkout --depth 1
--single-branch --branch semantic-kernel` into `.tmp/clean4543`, checkout at
`e26bd1be43a7f144e9dcb23833db142f775a8d60`. Transcripts committed beside this document as
`clean-clone-proof.out` and `clean-clone-arms.out`.

```
$ bash .scratch/4543-records-in-tree/remote-proof.sh ; echo PROOF_EXIT=$?
pinned_commit=8c0f5856fc24f0eb5b82e12356421c017b75c248
pin_drift=none — the pinned commit's records/ tree is identical to HEAD's
remote_ref=8c0f5856fc24f0eb5b82e12356421c017b75c248 (fetched by sha, not by branch name)
blobs_checked=25 expected_blobs=25 mismatches=0
gate_rc=0
criterion_rc=0 — the report agrees with the registry
{"ok":true,"rows":26,"archived":25,"checked":16,"declared":5,"declaredBlock":4,
 "by":{"A0":0,"A1":0,"A2":0,"A3":0,"A4":0,"A5":0}}
criteria: pin=0 blobs=0 gate=0 criterion=0   (0 = met)
RESULT: PASS — commit 8c0f5856 proven from the remote: 25/25 blobs hash to their names, gate ok
PROOF_EXIT=0

$ bash .scratch/4543-records-in-tree/arms.sh ; echo ARMS_EXIT=$?
ARM pass: ok — exit 0, output names: RESULT: PASS
ARM pin: ok — exit 1, output names: criterion pin
ARM blobs: ok — exit 1, output names: FAIL 8e8fba78…
ARM gate: ok — exit 1, output names: gate(rc=1)
ARM criterion-checked: ok — exit 5, output names: checked != the registry
ARM criterion-archived: ok — exit 4, output names: archived != the registry
ARMS: all 6 arms behaved as declared
ARMS_EXIT=0
```

Remote state, verbatim (`lsremote-after-2.txt`):

```
0559905221bd9d07da04abc11f8f090772514ed5\tHEAD
0559905221bd9d07da04abc11f8f090772514ed5\trefs/heads/master
e26bd1be43a7f144e9dcb23833db142f775a8d60\trefs/heads/semantic-kernel
```

`master` is byte-identical to what it was before this slice; the work is on `semantic-kernel`, pushed
without force. Merging to `master` remains the supervisor's decision.

## 14.12 A commit of mine has a nonsense message, and it is published

`c57842e` on `semantic-kernel` is titled `export GIT_AUTHOR_NAME` with body `x`. It is the result of
my own shell error: I chained `git commit -m 'export GIT_AUTHOR_NAME' -m 'x' 2>/dev/null; git
commit -F - <<MSG` so that the first would fail quietly and the real message would land. The first
succeeded, consumed the staged PIN change, and the heredoc message never reached a commit.

What it contains: one line, `.scratch/4543-records-in-tree/PIN` `8c0f5856…` → `1513eba5…`. Nothing
under `records/`, so `pin_drift` is still `none`. It is **not** force-pushed away: rewriting a
published delivery to improve its prose is a bigger defect than the prose.

`COMMIT-NOTE.md` records this next to the code, and is registered so it cannot quietly disappear.

The generalisation, and the reason it belongs in this document: I suppressed a command's stderr and
ignored its exit status, so a success was invisible — the exact shape of the defect this slice fixes.
`git log --oneline -1` before pushing, as §14.12's own root commit shows is enough.

## 14.13 Not done, unchanged

No rebuild of `81f9d543…`; `delivery-hashes.mjs`'s historical block untouched (it still reds on
block 1, correctly); no browser; holdout, the 12 gates, the 8 stale cases and the 6 unbound
acceptances untouched; SIGABRT still not registered as a known red. No push to `master`.

## 14.14 The fixed script still swallowed two failures — found by probing it, not by reading it

After the four criteria were ANDed into the exit status, I ran the script against a commit that
**is fetchable but carries no `records/`** (`--commit 0559905`, which is `origin/master`). The
transcript below is the unfixed script, verbatim:

```
=== 2. every archived blob fetched on demand and re-hashed ===
blobs_checked=0 expected_blobs=0 mismatches=0
=== 3. materialize only the paths the gate reads, then run it ===
fatal: path 'records/REGISTRY.jsonl' does not exist in '0559905...'
registry: rows=0 registered_files=0 register_rows=0
blobs_on_disk=0 materialize_failures=4
=== 4. the gate, in this clone, with its own exit status ===
gate_rc=0
criterion_rc=6 — the report is not parseable JSON — the gate wrote nothing usable
criteria: pin=0 blobs=1 gate=0 criterion=1
```

It did exit 1 — but for the wrong reasons, and two of its five readings were **vacuously green**:

1. **`git cat-file blob … | node -e …`** (twice) discarded both stages' exit status. Requirement 1
   says exactly not to do this. With the registry unreadable, `node` exited non-zero, the pipeline
   was accepted, and `rows=0` was printed as though it were a fact about the commit rather than a
   report that read nothing. `blobs_checked=0 expected_blobs=0 mismatches=0` passes `[ 0 -eq 0 ]`.
2. **`git cat-file blob "$COMMIT:$f" > "$f"` truncate-creates the destination before it fails.**
   So a file absent from the commit became a **0-byte file that exists**, and `node empty.js` exits
   **0** with no output — hence `gate_rc=0` with no report at all. That is the same disease as the
   original defect: a green reading produced by the absence of the thing being measured.

Fixes, each with an arm:

- The registry is written to a temp file first, both stages' statuses checked, emptiness and
  JSONL-parseability checked, and **`register_rows > 0` is required** — a registry with zero
  register rows makes criteria 2 and 4 compare `0 == 0`, so it is a failure, not a pass. It is now
  its **own named criterion** (`registry`), ANDed into the exit like the other four.
- Blobs and files are materialized through a temp file and `mv` only on success; a missing path is
  a *missing* path, never an empty one. A missing or empty gate script is a hard failure, and the
  archive count is compared against the registry's **distinct digests** (not its row count — two
  files with identical bytes share one content-addressed blob, which my first version of this
  check got wrong and the passing run caught).

The same probe now, verbatim:

```
  fatal: path 'records/REGISTRY.jsonl' does not exist in '0559905...'

RESULT: FAILED — criterion registry: commit 0559905221bd9d07da04abc11f8f090772514ed5 has no readable records/REGISTRY.jsonl — there is no registry to check against
criteria: pin=0 registry=1 blobs=0 gate=1 criterion=1
```

And the seven arms, including the new one, on the delivered pin:

```
ARM pass: ok — exit 0, output names: RESULT: PASS
ARM pin: ok — exit 1, output names: criterion pin
ARM registry: ok — exit 1, output names: criterion registry
ARM blobs: ok — exit 1, output names: FAIL 8e8fba78…
ARM gate: ok — exit 1, output names: gate(rc=1)
ARM criterion-checked: ok — exit 5, output names: checked != the registry
ARM criterion-archived: ok — exit 4, output names: archived != the registry

ARMS: all 7 arms behaved as declared
```

**What this says about the four-criteria fix.** It was right and it was not enough: it merged the
four verdicts the script *computed*, and I had not asked whether the script could compute a verdict
from nothing. The lesson is narrower than "check more things" — it is that **a criterion whose
inputs can be silently empty is not a criterion**, and the only way I found that was to point the
script at a commit that could not satisfy it.

## 14.15 Delivered state, and how to check it

Pin: `d349303b0f33228f2980db50e3a52188535ac1ab` (the commit these artifacts live in); tip
`f4f6e5f` bumps the pointer only. Branch `semantic-kernel` was pushed fast-forward in two steps,
`1bd230a..74b54bf` then `74b54bf..f4f6e5f`, never with force; `origin/master` is still `0559905`.

From a **fresh clone at `f4f6e5f`** (transcripts `tip-proof.out` `749287f3…`, `clean-clone-head.txt`
`38128697…`; the transcript's own `pinned_commit=` line reads `d349303b…`, the same sha the `PIN`
pointer names — that cross-check is why the transcript is trustworthy and the prose is not):

```
RESULT: PASS — commit d349303b proven from the remote: 40 distinct registered digests all archived,
40/40 blobs hash to their names, gate ok, A0-A5 as printed
criteria: pin=0 registry=0 blobs=0 gate=0 criterion=0   (0 = met)
```

and `arms.sh` → exit 0, **all 7 arms behaved as declared** (`tip-arms.out` `f51663ca…`).

So, for a stranger in a clean checkout of `semantic-kernel`: run the two commands in §14.6. **Green**
means the pinned commit is fetchable by sha, its registry is readable and non-vacuous, every distinct
registered digest is archived and hashes to its own name, the gate exits 0 *inside a clone built from
the remote*, and the gate's numbers agree with the registry in that commit. **Red** names which of
those five failed and exits non-zero. Always red by design, on every passing run: `KNOWN LOSSES (1)
semantic/verify.mjs 81f9d543…`.

What is still **not** proven by any of this: that the five development cases' business acceptance
works, or that the archived bytes are *correct* — only that they are *retrievable*.

One thing I got wrong while writing this section, recorded because it is the same defect as the one
the section fixes: I pasted a transcript from the previous pin into a paragraph claiming the final
one, twice. Each bump changes these files, so a document that declares its own evidence's digests
has to be written **after** the last bump, not during it. The check that would have caught me is in
the transcript itself: `pinned_commit=` must equal `PIN`, and any prose that disagrees is wrong.
