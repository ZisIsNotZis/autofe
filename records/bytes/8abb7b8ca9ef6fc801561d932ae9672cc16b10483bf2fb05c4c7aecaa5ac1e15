#!/usr/bin/env bash
# #4543 acceptance, from the remote itself — and it FAILS when a criterion fails.
#
# Two defects in the first version of this file, both of the shape this project exists to catch:
#
#   1. It proved whatever `refs/heads/semantic-kernel` pointed at that day. The branch moves; the
#      "re-verification" then answers a different question, and its output does not say so.
#   2. Its exit status was `bad == 0 && n == 16` only. `gate_rc` and the ok:true/archived check were
#      printed and then thrown away, so a RED gate still printed "RESULT: 16/16 ..." and exited 0.
#      A verification command that swallows its own failure is the defect, not a detail of it.
#
# So: the commit is PINNED, every criterion is ANDed into the exit status, and a failure names the
# criterion. Nothing is read from the caller's working tree — the script creates its own repo,
# fetches the pinned commit from the remote, pulls blobs on demand, and materializes only the paths
# the gate reads. A full clone of this history is ~568 MiB and dies at 600 s over ssh; that is
# transport cost, not a verdict, so the proof fetches trees only and 16 blobs on request.
#
# Criteria (all must hold, all printed with their value):
#
#   pin        the pinned commit is fetchable from the remote and is the tree being proven
#   blobs      every archived blob, fetched on demand, hashes to its own name
#   gate       `node records/signed-bytes.mjs` exits 0
#   criterion  its report says ok:true, archived == the registry's register rows, checked == the
#              registry's distinct registered files
#
# PIN is the commit whose `records/` tree is the delivery. A commit cannot name its own sha, so any
# change under records/ requires bumping PIN in a later commit that touches nothing under records/.
# Until that later commit exists, PIN names the previous records/ tree — and `git diff --stat
# PIN HEAD -- records/` is the honest way to see how far behind it is.
#
#   bash .scratch/4543-records-in-tree/remote-proof.sh [--commit <sha>]
#
# Negative arms (all five, reproducible): bash .scratch/4543-records-in-tree/arms.sh
# The pin lives in a POINTER FILE, not in this script, for one reason: this script is a registered
# file (records/REGISTRY.jsonl), so editing it reds A1 until it is re-registered. A commit cannot
# name its own sha, so the pin must be bumped by a commit AFTER the one it names — and if the pin
# were written here, that bump would itself be an edit to a registered file. The pointer file is
# deliberately NOT registered: it is a pointer, not an artifact, and bumping it changes no byte that
# anything depends on. Its absence is a loud failure, never a silent default.
#
# (First version of this: PIN_FILE was computed before ROOT existed, so the script exited 1 with a
# message about "no pointer file at /.scratch/..." — and arm 0 reported FAIL for a script that had
# merely been given no ROOT yet. Definition order, not logic. Learned by running.)
ROOT=$(cd "$(dirname "$0")/../.." && pwd) || exit 1
PIN_FILE=$ROOT/.scratch/4543-records-in-tree/PIN
[ -f "$PIN_FILE" ] || { echo "RESULT: FAILED — criterion pin: no pointer file at $PIN_FILE"; exit 1; }
PIN=$(tr -d ' \t\r\n' < "$PIN_FILE")
[ -n "$PIN" ] || { echo "RESULT: FAILED — criterion pin: the pointer file $PIN_FILE is empty"; exit 1; }
REMOTE=ssh://git@github.com/ZisIsNotZis/autofe.git
COMMIT=$PIN
while [ $# -gt 0 ]; do
    case "$1" in
        --commit) COMMIT=${2:-}; [ -n "$COMMIT" ] || { echo "RESULT: FAILED — criterion pin: --commit needs a sha"; exit 1; }; shift 2 ;;
        -h|--help) sed -n '2,33p' "$0"; exit 0 ;;
        *) echo "RESULT: FAILED — unknown argument: $1"; exit 1 ;;
    esac
done

mkdir -p "$ROOT/.tmp" || exit 1
TMP=$(mktemp -d "$ROOT/.tmp/proof4543.XXXXXX") || exit 1
WORK=$TMP/clone
cleanup() { rm -rf "$TMP"; }
trap cleanup EXIT
export GIT_TERMINAL_PROMPT=0
# shellcheck source=verify-blobs.sh
. "$ROOT/.scratch/4543-records-in-tree/verify-blobs.sh"

crit_pin=1; crit_registry=1; crit_blobs=1; crit_gate=1; crit_criterion=1
die() { echo; echo "RESULT: FAILED — criterion $1: $2"; echo "criteria: pin=$crit_pin registry=$crit_registry blobs=$crit_blobs gate=$crit_gate criterion=$crit_criterion"; exit 1; }

echo "=== 0. what is being proven ==="
echo "pinned_commit=$PIN"
echo "commit_under_test=$COMMIT"
# How far the pin is behind the records/ tree actually checked out here. A pin cannot name the
# commit that contains it, so a slice that changes records/ must bump PIN in a later commit that
# touches nothing under records/. This line makes that obligation visible instead of assumed: if it
# prints a non-empty diff, the pin is proving an older records/ tree than the one you are reading.
if git -C "$ROOT" rev-parse -q --verify "$PIN^{commit}" >/dev/null 2>&1; then
    drift=$(git -C "$ROOT" diff --stat "$PIN" HEAD -- records/ 2>/dev/null)
    if [ -z "$drift" ]; then
        echo "pin_drift=none — the pinned commit's records/ tree is identical to HEAD's"
    else
        echo "pin_drift=records/ differs between PIN and HEAD (the pin is behind; bump PIN in a commit that touches nothing under records/):"
        printf '%s\n' "$drift" | sed 's/^/  /'
    fi
else
    echo "pin_drift=unknown — PIN is not a commit in this working tree (normal in a fresh clone; the fetch in step 1 is what settles it)"
fi

echo
echo "=== 1. fetch that commit from the remote (trees only; blobs on demand) ==="
git init -q "$WORK" || die pin "git init failed"
git -C "$WORK" remote add origin "$REMOTE" || die pin "cannot add remote $REMOTE"
if ! git -C "$WORK" fetch -q --filter=blob:none --depth 1 origin "$COMMIT" 2>"$TMP/fetch.err"; then
    sed 's/^/  /' "$TMP/fetch.err"
    die pin "commit $COMMIT is not fetchable from $REMOTE — the pinned delivery does not exist on the remote"
fi
fetched=$(git -C "$WORK" rev-parse --verify -q "$COMMIT^{commit}" 2>/dev/null) || die pin "fetched, but $COMMIT is not a commit object"
[ "$fetched" = "$COMMIT" ] || die pin "asked for $COMMIT, got $fetched"
echo "remote_ref=$fetched (fetched by sha, not by branch name)"
crit_pin=0
cd "$WORK" || die pin "cannot enter $WORK"

echo
echo "=== 2. every archived blob fetched on demand and re-hashed ==="
check_blobs "$WORK" "$COMMIT" || crit_blobs=1
[ "$blob_bad" -eq 0 ] && [ "$blob_n" -eq "$blob_expected" ] && crit_blobs=0

echo
echo "=== 3. materialize only the paths the gate reads, then run it ==="
# The registry names the registered files; the document of record is A5's input; the mechanism is
# the gate. The registry itself is read from the COMMIT, never from this disk.
# Read the registry as a FILE, with its own exit status, before parsing it. `git cat-file | node -e`
# hides both stages' status behind the pipeline, and an unreadable registry then parses to ZERO rows —
# which every count below accepts as "nothing to check". (Found by probing --commit <a commit with
# no records/>: it printed `blobs_checked=0 expected_blobs=0` and `rows=0` as though they were green.)
REG_FILE=$TMP/REGISTRY.jsonl
if ! git cat-file blob "$COMMIT:records/REGISTRY.jsonl" > "$REG_FILE" 2> "$TMP/reg.err"; then
    sed 's/^/  /' "$TMP/reg.err"
    die registry "commit $COMMIT has no readable records/REGISTRY.jsonl — there is no registry to check against"
fi
[ -s "$REG_FILE" ] || die registry "records/REGISTRY.jsonl in $COMMIT is empty — there is no registry to check against"

reg_rows=$(node -e 'const fs=require("fs");const rows=fs.readFileSync(process.argv[1],"utf8").split(/\r?\n/).filter(Boolean).map(l=>JSON.parse(l));const reg=rows.filter(r=>r.kind==="register");console.log(rows.length+" "+new Set(reg.map(r=>r.file)).size+" "+reg.length+" "+new Set(reg.map(r=>r.sha256)).size)' "$REG_FILE") \
    || die registry "$COMMIT's registry does not parse as JSONL"
total_rows=$(echo "$reg_rows" | cut -d' ' -f1)
expected_checked=$(echo "$reg_rows" | cut -d' ' -f2)
expected_archived=$(echo "$reg_rows" | cut -d' ' -f3)
expected_digests=$(echo "$reg_rows" | cut -d' ' -f4)
echo "registry: rows=$total_rows registered_files=$expected_checked register_rows=$expected_archived distinct_digests=$expected_digests"
# Zero register rows makes criteria 2 and 4 vacuous: every comparison would be 0 == 0. A delivery
# with no registered rows is not one that passed; it is one that proved nothing.
[ "$expected_archived" -gt 0 ] || die registry "$COMMIT's registry has 0 register rows — nothing would be checked, so nothing can be proven"

FILES_OUT=$TMP/registered-files.txt
node -e 'const fs=require("fs");const rows=fs.readFileSync(process.argv[1],"utf8").split(/\r?\n/).filter(Boolean).map(l=>JSON.parse(l));const f=new Set();for(const r of rows)if(r.kind==="register")f.add(r.file);console.log([...f].join("\n"))' "$REG_FILE" > "$FILES_OUT" \
    || die registry "cannot list the registered files from $COMMIT's registry"
mapfile -t FILES < "$FILES_OUT"
crit_registry=0
# The proof's own archive count must account for every distinct digest the registry cites, or
# criterion 2 is vacuous too (0 blobs in the commit, 0 found, 0 mismatched). A2 inside the gate
# catches missing blobs, but only if materialization worked; this makes the proof say it itself.
# Compare against DISTINCT digests, not row count: two files with identical bytes share one
# content-addressed blob (here clean-clone-arms.out and tip-arms.out), and demanding a blob per row
# would red a correct archive. (My first version did exactly that and failed the passing path —
# found by running it, which is also how the gate's own `archived` is counted.)
if [ "$blob_expected" -ne "$expected_digests" ]; then
    echo "archive_count_mismatch: registry cites $expected_digests distinct digests, the commit carries $blob_expected archived blobs"
    crit_blobs=1
fi
FILES+=(.scratch/4493-receipt-binding/RESULT.md records/signed-bytes.mjs records/README.md records/REGISTRY.jsonl)
mkdir -p records/bytes
# The archive must land on disk too, or A2 correctly reds: step 2 proved the blobs EXIST on the
# remote, but the gate asks a different question — do the bytes this commit would carry hash to
# their names. (Learned by running: with records/bytes/ empty the gate returned archived:0, A2:16,
# which is the assertion doing its job.) Materialization failures are counted separately from blob
# mismatches; conflating them would let one criterion's failure be reported under another's name.
miss=0
# Write through a temp file and rename only on success. `git cat-file ... > dest` TRUNCATE-CREATES dest
# when the path is absent from the commit, so a missing file becomes an EMPTY one that exists — and
# `node empty.js` exits 0 with no output, i.e. a green gate reading from bytes the commit does not
# have. (That is what the probe found: gate_rc=0 alongside materialize_failures=4.)
materialize() { # <path-in-commit> <destination>; 0 ok, 1 missing, 2 empty
    local src=$1 dst=$2 tmp="$TMP/materialize.$$.$RANDOM"
    if ! git cat-file blob "$COMMIT:$src" > "$tmp" 2>/dev/null; then rm -f "$tmp"; return 1; fi
    if [ ! -s "$tmp" ]; then rm -f "$tmp"; return 2; fi
    mv "$tmp" "$dst"
}
for path in $(git ls-tree -r --name-only "$COMMIT" records/bytes); do
    materialize "$path" "records/bytes/$(basename "$path")" \
        || { echo "MISSING BLOB: $path"; miss=$((miss + 1)); }
done
for f in "${FILES[@]}"; do
    [ -n "$f" ] || continue
    mkdir -p "$(dirname "$f")"
    materialize "$f" "$f"
    case $? in
        0) echo "materialized $f" ;;
        1) echo "MISSING IN COMMIT: $f"; miss=$((miss + 1)) ;;
        2) echo "EMPTY IN COMMIT: $f"; miss=$((miss + 1)) ;;
    esac
done
echo "blobs_on_disk=$(ls records/bytes 2>/dev/null | wc -l | tr -d ' ') materialize_failures=$miss"
[ "$miss" -eq 0 ] || crit_blobs=1

# The negative arm. Off unless asked for, and loud when on: a run with a fault injected must not be
# mistakable for a run of the real commit.
if [ -n "${PROOF_FAULT:-}" ]; then
    case "$PROOF_FAULT" in
        mutate-archive:*)
            target="records/bytes/${PROOF_FAULT#mutate-archive:}"
            [ -f "$target" ] || die blobs "PROOF_FAULT names $target, which was not materialized"
            node -e 'const fs=require("fs");const p=process.argv[1];const b=fs.readFileSync(p);b[0]^=0x01;fs.writeFileSync(p,b)' "$target" \
                || die blobs "PROOF_FAULT could not mutate $target"
            echo "!! PROOF_FAULT ACTIVE: one byte flipped in $target — THIS RUN IS A NEGATIVE ARM AND MUST FAIL"
            ;;
        *) die blobs "unknown PROOF_FAULT=$PROOF_FAULT" ;;
    esac
fi

echo
echo "=== 4. the gate, in this clone, with its own exit status ==="
# A missing or empty gate script is not a passing gate. Before the materialization fix, an absent
# records/signed-bytes.mjs became a 0-byte file and `node` exited 0 on it: gate_rc=0 with no report.
if [ ! -s records/signed-bytes.mjs ]; then
    die gate "the gate script is missing or empty in $COMMIT — there is nothing to run"
fi
node records/signed-bytes.mjs > "$TMP/gate.json" 2> "$TMP/gate.err"
gate_rc=$?
echo "gate_rc=$gate_rc"
[ "$gate_rc" -eq 0 ] && crit_gate=0
check_criterion "$TMP/gate.json" "$expected_archived" "$expected_checked"
crit_rc=$?
echo "criterion_rc=$crit_rc — $(criterion_message "$crit_rc" "$expected_archived" "$expected_checked")"
[ "$crit_rc" -eq 0 ] && crit_criterion=0
node -e 'const fs=require("fs");const r=JSON.parse(fs.readFileSync(process.argv[1],"utf8"));console.log(JSON.stringify({ok:r.ok,rows:r.rows,archived:r.archived,checked:r.checkedAgainstDisk.length,declared:r.declaredInDelivery,declaredBlock:r.declaredBlock,by:r.failuresByAssertion}));if(!r.ok)for(const f of r.failures)console.log("  "+f.assertion+" "+f.file+" :: "+f.detail)' "$TMP/gate.json" \
    || echo "  (report unparseable — see gate_rc and stderr)"
echo "--- stderr ---"
cat "$TMP/gate.err"

echo
echo "criteria: pin=$crit_pin registry=$crit_registry blobs=$crit_blobs gate=$crit_gate criterion=$crit_criterion   (0 = met)"
failing=""
[ "$crit_pin" -eq 0 ] || failing="$failing pin"
[ "$crit_registry" -eq 0 ] || failing="$failing registry"
[ "$crit_blobs" -eq 0 ] || failing="$failing blobs($blob_bad mismatched of $blob_n/$blob_expected, $miss materialize failures)"
[ "$crit_gate" -eq 0 ] || failing="$failing gate(rc=$gate_rc)"
[ "$crit_criterion" -eq 0 ] || failing="$failing criterion(rc=$crit_rc: $(criterion_message "$crit_rc" "$expected_archived" "$expected_checked"))"
if [ -z "$failing" ]; then
    echo "RESULT: PASS — commit $COMMIT proven from the remote: $expected_digests distinct registered digests all archived, $blob_n/$blob_expected blobs hash to their names, gate ok, A0-A5 as printed"
    exit 0
fi
echo "RESULT: FAILED —$failing"
exit 1
