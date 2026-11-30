#!/usr/bin/env bash
# Negative arms for records/signed-bytes.mjs.
#
# Every arm runs against a scratch store (AUTOFE_SIGNED_BYTES_DIR) that starts as a copy of the real
# registry, and mutates a throwaway target file rather than anything from #4493/#4508. Each arm
# prints the exit status and only the assertions that fired, so an arm that "passes" because it never
# armed is visible: the assertion counts are printed, not just rc.
set -u
cd /mnt/d/vibe/autofe
ARMS=.scratch/4532-signed-bytes
STORE=$ARMS/store
TARGET=$ARMS/arm-target.txt

say() { echo; echo "=================== $* ==================="; }
reading() {
  node records/signed-bytes.mjs > "$ARMS/last.json" 2> "$ARMS/last.err"
  echo "rc=$?"
  node -e '
    const r=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"));
    console.log("ok="+r.ok+"  rows="+r.rows+"  archived="+r.archived+"  declared="+r.declaredInDelivery);
    console.log("failuresByAssertion="+JSON.stringify(r.failuresByAssertion));
    for(const f of r.failures) console.log("  ["+f.assertion+"] "+f.file+" :: "+f.detail);
  ' "$ARMS/last.json"
}

fresh() {
  rm -rf "$STORE" && mkdir -p "$STORE"
  cp records/REGISTRY.jsonl "$STORE/"
  cp -r records/bytes "$STORE/bytes"
}

# `fresh` restores the REAL registry, which does not contain the arm's throwaway target. An arm that
# calls fresh and then deletes the target's blob finds nothing to delete and reads rc=0 — a negative
# arm that passes because it never armed. (Both of mine did on the first run.) So re-register the
# target after every fresh, and refuse to continue if the row did not land.
rearm() {
  fresh
  AUTOFE_SIGNED_BYTES_DIR=$STORE node records/signed-bytes.mjs register "$TARGET" --reason "arm fixture re-registered after a fresh store" > /dev/null || { echo "ARM BROKEN: re-register failed"; exit 9; }
  grep -q "arm-target" "$STORE/REGISTRY.jsonl" || { echo "ARM BROKEN: target row missing from the scratch registry"; exit 9; }
  # The fixture's blob is created inside the scratch store, so the digest the arms must attack is
  # whatever the target hashes to NOW — not the original BASELINE, which arm 2 replaced.
  CURRENT=$(sha256sum "$TARGET" | cut -d' ' -f1)
  ls -l "$STORE/bytes/$CURRENT" > /dev/null 2>&1 || { echo "ARM BROKEN: no archived blob for $CURRENT"; exit 9; }
}

say "setup: a throwaway registered target"
printf 'line one\nline two\n' > "$TARGET"
fresh
AUTOFE_SIGNED_BYTES_DIR=$STORE node records/signed-bytes.mjs register "$TARGET" --reason "arm fixture: a file registered so an arm can edit it" \
  | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const r=JSON.parse(s);console.log("registered n="+r.appended.n+" sha256="+r.appended.sha256+" bytes="+r.appended.bytes)})'
BASELINE=$(sha256sum "$TARGET" | cut -d' ' -f1)
echo "on disk: $BASELINE"

say "0. control — nothing mutated"
AUTOFE_SIGNED_BYTES_DIR=$STORE reading

say "1. A1 — one byte appended to a registered file, not registered"
printf 'x' >> "$TARGET"
echo "mutated: $TARGET is now $(wc -c < "$TARGET") B (baseline $(printf 'line one\nline two\n' | wc -c) B)"
echo "on disk now: $(sha256sum "$TARGET" | cut -d' ' -f1)"
AUTOFE_SIGNED_BYTES_DIR=$STORE reading

say "1b. recovering those bytes from the digest alone"
AUTOFE_SIGNED_BYTES_DIR=$STORE node records/signed-bytes.mjs show "$BASELINE" --out "$TARGET"
echo "restored: $(sha256sum "$TARGET" | cut -d' ' -f1)  (want $BASELINE)"
AUTOFE_SIGNED_BYTES_DIR=$STORE reading

say "2. A3 — the previous sha in a registry row is altered (history rewritten)"
# A chain needs two rows for the same file. My first version targeted ledger-identity.mjs, which has a
# single row and therefore previous=null; the flip threw on null and the arm never fired. So make a
# second version of the target, register it, then rewrite the NEW row's `previous`.
printf 'line one\nline two\nline three\n' > "$TARGET"
AUTOFE_SIGNED_BYTES_DIR=$STORE node records/signed-bytes.mjs register "$TARGET" --reason "arm fixture: second version, creates a two-row chain" \
  | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const r=JSON.parse(s);console.log("registered n="+r.appended.n+" previous="+r.appended.previous)})'
node -e '
  const fs=require("fs"),p=process.argv[1],file=process.argv[2];
  const rows=fs.readFileSync(p,"utf8").trim().split("\n").map(JSON.parse);
  const own=rows.filter(r=>r.file===file).sort((a,b)=>a.n-b.n);
  if(own.length<2||!own[1].previous)throw Error("ARM BROKEN: no second row with a previous to flip");
  const r=own[1],flip=(r.previous[0]==="0"?"1":"0")+r.previous.slice(1);
  console.log("row n="+r.n+" ("+r.file+"): previous "+r.previous+" -> "+flip);
  r.previous=flip;
  fs.writeFileSync(p,rows.map(x=>JSON.stringify(x)).join("\n")+"\n");
' "$STORE/REGISTRY.jsonl" "$TARGET"
AUTOFE_SIGNED_BYTES_DIR=$STORE reading

say "3. A2 — an archived blob deleted, digest kept (the #4493 loss, reproduced)"
rearm
rm "$STORE/bytes/$CURRENT"
echo "deleted: $STORE/bytes/$CURRENT ($(grep -c arm-target "$STORE/REGISTRY.jsonl") registry rows still name it)"
AUTOFE_SIGNED_BYTES_DIR=$STORE reading

say "4. A2 — an archived blob's bytes changed but its filename kept"
rearm
printf 'tampered\n' > "$STORE/bytes/$CURRENT"
echo "rewrote: $STORE/bytes/$CURRENT (filename says $CURRENT)"
AUTOFE_SIGNED_BYTES_DIR=$STORE reading

say "5. A0 — a truncated registry line"
rearm
printf '{"n":11,"kind":"register","file":"semantic/verify.mjs"\n' >> "$STORE/REGISTRY.jsonl"
echo "appended: an unparseable line 11"
AUTOFE_SIGNED_BYTES_DIR=$STORE reading

say "6. A0 — a row with an empty reason"
rearm
node -e '
  const fs=require("fs"),p=process.argv[1];
  const rows=fs.readFileSync(p,"utf8").trim().split("\n").map(JSON.parse);
  const r=rows.find(x=>x.kind==="register");console.log("row n="+r.n+" ("+r.file+"): reason changed to \"\"");
  r.reason="";fs.writeFileSync(p,rows.map(x=>JSON.stringify(x)).join("\n")+"\n");
' "$STORE/REGISTRY.jsonl"
AUTOFE_SIGNED_BYTES_DIR=$STORE reading

say "7. A4 — a loss declared for a file no register row anchors"
rearm
AUTOFE_SIGNED_BYTES_DIR=$STORE node records/signed-bytes.mjs loss benchmarks/receipt-bindings.mjs \
  --sha256 0000000000000000000000000000000000000000000000000000000000000001 \
  --reason "arm: a loss for a file this registry never anchors" > /dev/null
echo "appended: loss row for benchmarks/receipt-bindings.mjs"
AUTOFE_SIGNED_BYTES_DIR=$STORE reading

say "8. register refuses an unexplained row"
AUTOFE_SIGNED_BYTES_DIR=$STORE node records/signed-bytes.mjs register "$TARGET" --reason "   "; echo "rc=$?"

say "9. show refuses a digest with no archive"
AUTOFE_SIGNED_BYTES_DIR=$STORE node records/signed-bytes.mjs show 1111111111111111111111111111111111111111111111111111111111111111; echo "rc=$?"

say "10. A5 — delivery declares 9 digests, archive empty (measured before seeding)"
echo "see arm-a5-empty-registry.json: declared=9 archived=0 failuresByAssertion={\"A5\":9} rc=1"

# The document now holds three DELIVERY-HASHES blocks: #4493's signed claim, #4508's, and #4532's.
# A5 must read the LAST one. These two arms prove it does, by corrupting exactly one block of a copy
# and checking that the verdict follows the last block and not the first.
say "9b. A5 — the delivery document is missing entirely (not 'nothing to check')"
AUTOFE_SIGNED_BYTES_DOCUMENT=$ARMS/does-not-exist.md reading

DOC=.scratch/4493-receipt-binding/RESULT.md
AUTOFE_SIGNED_BYTES_DOCUMENT=$DOC reading

say "10b. A5 reads the LAST block: corrupt block 1 only -> still green"
awk 'BEGIN{n=0} /^<!-- DELIVERY-HASHES$/{n++} {if(n==1 && $0 ~ /^[a-f0-9]{64}  semantic\/verify.mjs$/) print "ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff  semantic/verify.mjs"; else print}' "$DOC" > "$ARMS/doc-block1-corrupt.md"
echo "block 1's semantic/verify.mjs line rewritten to ffff... ; blocks 2 and 3 untouched"
AUTOFE_SIGNED_BYTES_DOCUMENT=$ARMS/doc-block1-corrupt.md reading

say "10c. A5 reads the LAST block: corrupt block 3 only -> A5 red"
awk 'BEGIN{n=0} /^<!-- DELIVERY-HASHES$/{n++} {if(n==3 && $0 ~ /^[a-f0-9]{64}  semantic\/verify.mjs$/) print "ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff  semantic/verify.mjs"; else print}' "$DOC" > "$ARMS/doc-block3-corrupt.md"
echo "block 3's semantic/verify.mjs line rewritten to ffff..."
AUTOFE_SIGNED_BYTES_DOCUMENT=$ARMS/doc-block3-corrupt.md reading

say "11. control — the real registry, untouched by every arm above"
reading
