#!/usr/bin/env bash
# #4543 acceptance, from the remote itself.
#
# A full --depth 1 clone of this branch is ~568 MiB of tree and died at 600 s with
# "fatal: early EOF" over ssh; a sparse checkout that named too broad a pattern then began
# materializing the whole tree. Both are transport cost, not verdicts. The proof is therefore
# the smallest thing that actually settles the question:
#
#   1. a blob-filtered clone (trees only, --no-checkout) of the REMOTE ref
#   2. every one of the 16 archive blobs fetched ON DEMAND from the remote, re-hashed
#   3. the 12 registered files + the document of record materialized by `git cat-file`, then
#      the gate runs: A1 compares disk with the registry, A2 the archive, A5 the document
#
# Nothing here is copied from the local working tree; every byte comes from the remote.
set -u
cd "$(dirname "$0")/../.." || exit 1
REMOTE=ssh://git@github.com/ZisIsNotZis/autofe.git
BRANCH=semantic-kernel
WORK=.tmp/rc4543

rm -rf "$WORK"
export GIT_TERMINAL_PROMPT=0

echo "=== 1. blob-filtered clone of the remote ref ==="
git clone --filter=blob:none --no-checkout --depth 1 --single-branch \
    --branch "$BRANCH" "$REMOTE" "$WORK" 2>&1 | tail -3
[ ${PIPESTATUS[0]} -eq 0 ] || exit 1
cd "$WORK" || exit 1
echo "remote_ref=$(git rev-parse HEAD)"

echo
echo "=== 2. every archived blob fetched on demand and re-hashed ==="
bad=0; n=0
for path in $(git ls-tree -r --name-only HEAD records/bytes); do
    want=$(basename "$path")
    got=$(git cat-file blob "HEAD:$path" 2>/dev/null | sha256sum | cut -d' ' -f1)
    n=$((n + 1))
    if [ "$got" = "$want" ]; then echo "OK   $want"; else echo "FAIL $want -> $got"; bad=$((bad + 1)); fi
done
echo "blobs_checked=$n mismatches=$bad"

echo
echo "=== 3. materialize only the paths the gate reads, then run it ==="
# The registry names 12 files; the document of record is A5's input; the mechanism is the gate.
mapfile -t FILES < <(git cat-file blob HEAD:records/REGISTRY.jsonl \
    | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const f=new Set();for(const l of s.trim().split("\n")){const r=JSON.parse(l);if(r.kind==="register")f.add(r.file)}console.log([...f].join("\n"))})')
FILES+=(.scratch/4493-receipt-binding/RESULT.md records/signed-bytes.mjs records/README.md records/REGISTRY.jsonl)
mkdir -p records/bytes
# The archive itself must also land on disk, or A2 correctly reds: step 2 proved the blobs
# EXIST on the remote, but the gate asks a different question — do the bytes this checkout
# would carry hash to their names. (Learned by running: with records/bytes/ empty the gate
# returned archived:0, A2:16, which is the assertion doing its job.)
for path in $(git ls-tree -r --name-only HEAD records/bytes); do
    git cat-file blob "HEAD:$path" > "records/bytes/$(basename "$path")" 2>/dev/null \
        || { echo "MISSING BLOB: $path"; bad=$((bad + 1)); }
done
for f in "${FILES[@]}"; do
    mkdir -p "$(dirname "$f")"
    if git cat-file blob "HEAD:$f" > "$f" 2>/dev/null; then echo "materialized $f"; else echo "MISSING IN COMMIT: $f"; bad=$((bad + 1)); fi
done

echo "blobs_on_disk=$(ls records/bytes 2>/dev/null | wc -l)"
node records/signed-bytes.mjs > /tmp/rp.json 2>/tmp/rp.err
echo "gate_rc=$?"
node -e 'const r=require("/tmp/rp.json");if(r.ok!==true||r.archived!==16){process.exit(3)}'
echo "criterion_ok=$?  (0 means ok:true and archived:16)"
node -e 'const r=require("/tmp/rp.json");console.log(JSON.stringify({ok:r.ok,rows:r.rows,archived:r.archived,checked:r.checkedAgainstDisk.length,declared:r.declaredInDelivery,declaredBlock:r.declaredBlock,by:r.failuresByAssertion}))'
echo "--- stderr ---"
cat /tmp/rp.err

echo
if [ "$bad" -eq 0 ] && [ "$n" -eq 16 ]; then echo "RESULT: 16/16 remote blobs hash to their names"; else echo "RESULT: FAILED ($n checked, $bad bad)"; exit 1; fi
