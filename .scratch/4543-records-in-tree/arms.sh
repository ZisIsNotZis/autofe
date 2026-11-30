#!/usr/bin/env bash
# #4543 — the arms, reproducible.
#
#   bash .scratch/4543-records-in-tree/arms.sh              # run; prints to stdout, touches no file
#   bash .scratch/4543-records-in-tree/arms.sh --record     # run and rewrite arms.log (promote a transcript)
#
# arm 0  pass       the pinned commit, no faults                 expect exit 0,  "RESULT: PASS"
# arm 1  pin        a sha the remote does not have               expect exit 1,  names `criterion pin`
# arm 1b registry   a real commit that carries no records/        expect exit 1,  names `criterion registry`
# arm 2  blobs      an archive blob that is not its own digest   expect exit 1,  names the bad digest
#                   runs check_blobs from verify-blobs.sh — the same function the proof runs
# arm 3  gate       one byte flipped in an archived blob         expect exit 1,  names `gate(rc=1)`
#                   THE SUPERVISOR'S FINDING: the first version of remote-proof.sh exited 0 and
#                   printed "RESULT: 16/16 ..." in exactly this situation.
# arm 4  criterion  a report with one entry removed from checkedAgainstDisk   expect exit 5
# arm 5  criterion  a report with archived decremented                       expect exit 4
#
# Each arm declares its expected exit AND a string its output must contain. An arm that reds for
# the wrong reason is a failure, not a pass — that is how negative tests usually rot. Two of these
# were wrong before they were right; see §14.4 of the delivery document.
#
# `--record` is deliberate, not automatic: arms.log is a REGISTERED file, so rewriting it on the
# way past reds A1 on the next gate. That is exactly what happened on the first version of this
# script (the gate was right; the artifact design was wrong). A re-run must not invalidate a
# registered file, so recording is an act you choose when the transcript is promoted to the tree.
set -u
cd "$(dirname "$0")" || exit 1
PROOF=./remote-proof.sh
ROOT=$(cd ../.. && pwd)
TMP=$(mktemp -d "$ROOT/.tmp/arms4543.XXXXXX") || exit 1
trap 'rm -rf "$TMP"' EXIT
LOG="$ROOT/.scratch/4543-records-in-tree/arms.log"
RECORD=0
[ "${1:-}" = "--record" ] && RECORD=1
: > "$TMP/run.log"
failures=0

say() {
    if [ "$RECORD" -eq 1 ]; then echo "$@" | tee -a "$LOG"; else echo "$@"; fi
}

run_arm() { # <name> <expect-rc> <expect-substring> <command...>
    local name=$1 expect_rc=$2 expect_text=$3; shift 3
    local out rc
    out=$("$@" 2>&1); rc=$?
    { echo "=== arm: $name ==="; echo "$out"; echo "exit=$rc (expected $expect_rc)"; echo; } >> "$TMP/run.log"
    if [ "$RECORD" -eq 1 ]; then
        { echo "=== arm: $name ==="; echo "$out"; echo "exit=$rc (expected $expect_rc)"; echo; } >> "$LOG"
    fi
    if [ "$rc" -ne "$expect_rc" ]; then
        say "ARM $name: FAIL — exit $rc, expected $expect_rc"; failures=$((failures + 1)); return
    fi
    if ! printf '%s' "$out" | grep -qF -- "$expect_text"; then
        say "ARM $name: FAIL — exit was right but output lacks: $expect_text"; failures=$((failures + 1)); return
    fi
    say "ARM $name: ok — exit $rc, output names: $expect_text"
}

# shellcheck source=verify-blobs.sh
. ./verify-blobs.sh

# ---- arm 0: the delivered commit passes
run_arm pass 0 'RESULT: PASS' bash "$PROOF"

# ---- arm 1: pin criterion — a sha the remote does not have
run_arm pin 1 'criterion pin' bash "$PROOF" --commit deadbeef00000000000000000000000000000000

# ---- arm 1b: registry criterion — a commit that exists but carries no records/REGISTRY.jsonl
# This is the hole found after the four criteria were already ANDed: a commit without a registry
# printed `registry: rows=0` and `blobs_checked=0 expected_blobs=0 mismatches=0`, and both criteria
# read as met because every comparison was 0 == 0. 0559905 is `origin/master`, which has no records/.
run_arm registry 1 'criterion registry' bash "$PROOF" --commit 0559905221bd9d07da04abc11f8f090772514ed5

# ---- arm 2: blobs criterion — a tree whose archive blob is not its own digest
mkdir -p "$TMP/badrepo/records/bytes"
git -C "$TMP/badrepo" init -q
printf 'these bytes are not that digest' > "$TMP/badrepo/records/bytes/8e8fba78483f2be64dff172d8f4a727deb036e2bed7ecb19a7ed2da8aa1001be"
printf 'a blob whose own digest is its name\n' > "$TMP/badrepo/records/bytes/$(printf 'a blob whose own digest is its name\n' | sha256sum | cut -d' ' -f1)"
{ git -C "$TMP/badrepo" add -A records/bytes && git -C "$TMP/badrepo" -c user.name=arm -c user.email=arm@local commit -qm fixture; } >> "$TMP/run.log" 2>&1
blob_arm() { check_blobs "$TMP/badrepo" HEAD; }
run_arm blobs 1 'FAIL 8e8fba78483f2be64dff172d8f4a727deb036e2bed7ecb19a7ed2da8aa1001be' blob_arm

# ---- arm 3: gate criterion — one byte flipped after the blob arrived intact
run_arm gate 1 'gate(rc=1)' env PROOF_FAULT=mutate-archive:8e8fba78483f2be64dff172d8f4a727deb036e2bed7ecb19a7ed2da8aa1001be bash "$PROOF"

# ---- arms 4 and 5: criterion comparisons 5 and 4
# A synthetic but WELL-FORMED report, not one scraped from this working tree: the tree's gate can be
# legitimately red (A1 on a file someone is mid-edit on), and a fixture that needs the tree to be
# green would turn "this tree has an open edit" into "the criterion check is broken". The shape is
# the gate's real shape — ok, rows, archived, checkedAgainstDisk, declaredInDelivery, declaredBlock,
# failuresByAssertion — so check_criterion parses it exactly as it parses the gate's own output.
mkdir -p "$TMP/crit"
node -e '
const fs=require("fs");const n=3;
const report={ok:true,rows:8,archived:6,
  checkedAgainstDisk:Array.from({length:n},(_,i)=>({file:"f"+(i+1),sha256:"0".repeat(64),bytes:10})),
  declaredInDelivery:2,declaredBlock:1,by:{A0:0,A1:0,A2:0,A3:0,A4:0,A5:0},failures:[]};
fs.writeFileSync(process.argv[1],JSON.stringify(report));' "$TMP/crit/real.json"
want_arch=$(node -e 'console.log(JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")).archived)' "$TMP/crit/real.json")
want_chk=$(node -e 'console.log(JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")).checkedAgainstDisk.length)' "$TMP/crit/real.json")
say "arm fixtures: synthetic report has archived=$want_arch checkedAgainstDisk=$want_chk"

# comparison 5: one registered file missing from checkedAgainstDisk
node -e 'const fs=require("fs");const r=JSON.parse(fs.readFileSync(process.argv[1],"utf8"));r.checkedAgainstDisk.pop();fs.writeFileSync(process.argv[2],JSON.stringify(r))' "$TMP/crit/real.json" "$TMP/crit/short-checked.json"
crit5_arm() { check_criterion "$TMP/crit/short-checked.json" "$want_arch" "$want_chk"; local rc=$?; echo "criterion_message: $(criterion_message $rc "$want_arch" "$want_chk")"; return $rc; }
run_arm criterion-checked 5 'checked != the registry' crit5_arm

# comparison 4: archived one short, checked still exact
node -e 'const fs=require("fs");const r=JSON.parse(fs.readFileSync(process.argv[1],"utf8"));r.archived-=1;fs.writeFileSync(process.argv[2],JSON.stringify(r))' "$TMP/crit/real.json" "$TMP/crit/short-archived.json"
crit4_arm() { check_criterion "$TMP/crit/short-archived.json" "$want_arch" "$want_chk"; local rc=$?; echo "criterion_message: $(criterion_message $rc "$want_arch" "$want_chk")"; return $rc; }
run_arm criterion-archived 4 'archived != the registry' crit4_arm

say ""
if [ "$failures" -eq 0 ]; then
    say "ARMS: all 7 arms behaved as declared"
    [ "$RECORD" -eq 1 ] && say "transcript written to $LOG"
    exit 0
fi
say "ARMS: $failures arm(s) did not behave as declared"
[ "$RECORD" -eq 1 ] && say "partial transcript written to $LOG"
exit 1
