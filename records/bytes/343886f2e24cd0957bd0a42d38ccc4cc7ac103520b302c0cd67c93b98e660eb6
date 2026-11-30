# The two checks that need more than an exit status, kept here so the arms in arms.sh red the
# SAME code the proof runs. An arm that exercises a re-implementation proves the re-implementation
# works, which is not the question being asked.
#
# Sourced by remote-proof.sh and by arms.sh.

# check_blobs <work-dir> <commit>
#
# Every blob under records/bytes/ in <commit> must hash to its own basename, i.e. the archive must be
# content-addressed and not a pile of files with famous names. Sets blob_n, blob_expected, blob_bad.
# Returns 0 iff every blob matched AND the count is the count the tree has.
check_blobs() {
    local dir=$1 commit=$2 path want got
    local -a paths
    blob_n=0; blob_bad=0
    blob_expected=$(git -C "$dir" ls-tree -r --name-only "$commit" records/bytes 2>/dev/null | wc -l | tr -d ' ')
    [ -n "$blob_expected" ] || blob_expected=0
    mapfile -t paths < <(git -C "$dir" ls-tree -r --name-only "$commit" records/bytes 2>/dev/null)
    for path in "${paths[@]}"; do
        [ -n "$path" ] || continue
        want=$(basename "$path")
        got=$(git -C "$dir" cat-file blob "$commit:$path" 2>/dev/null | sha256sum | cut -d' ' -f1)
        blob_n=$((blob_n + 1))
        if [ "$got" = "$want" ]; then
            echo "OK   $want"
        else
            echo "FAIL $want -> ${got:-(unreadable blob)}"
            blob_bad=$((blob_bad + 1))
        fi
    done
    echo "blobs_checked=$blob_n expected_blobs=$blob_expected mismatches=$blob_bad"
    [ "$blob_n" -eq "$blob_expected" ] && [ "$blob_bad" -eq 0 ]
}

# check_criterion <report.json> <expected_archived> <expected_checked>
#
# The gate exiting 0 is not the same question as "the report agrees with the registry". A registry
# with 16 register rows whose archive holds 15 blobs can still print ok:true if a row is a `loss`;
# the numbers are what tie the reading to the commit. Distinct exit codes so a failure names which
# comparison failed rather than just "bad report":
#
#   3  ok !== true
#   4  archived !== expected_archived
#   5  checked !== expected_checked
check_criterion() {
    local report=$1 want_archived=$2 want_checked=$3
    node -e '
const fs=require("fs");
let r; try { r = JSON.parse(fs.readFileSync(process.argv[1],"utf8")); } catch (e) { process.exit(6); }
const a=+process.argv[2], c=+process.argv[3];
if (r.ok !== true) process.exit(3);
if (r.archived !== a) process.exit(4);
if (!Array.isArray(r.checkedAgainstDisk) || r.checkedAgainstDisk.length !== c) process.exit(5);
process.exit(0);' "$report" "$want_archived" "$want_checked"
}

# criterion_message <rc> <expected_archived> <expected_checked>
criterion_message() {
    case "$1" in
        0) echo "the report agrees with the registry" ;;
        3) echo "ok is not true — the gate disagrees with itself" ;;
        4) echo "archived != the registry's $2 register rows — blobs are missing from the archive" ;;
        5) echo "checked != the registry's $3 distinct files — a registered file was not read from disk" ;;
        6) echo "the report is not parseable JSON — the gate wrote nothing usable" ;;
        *) echo "unexpected criterion exit $1" ;;
    esac
}
