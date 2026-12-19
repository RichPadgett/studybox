#!/usr/bin/env bash
# Publish library recordings from the Pi, one at a time, and free the Pi's local audio
# once the cloud copy is confirmed.
#
#   scripts/publish-library.sh --unpublished            publish every completed, unpublished document
#   scripts/publish-library.sh ID [ID ...]              publish specific recordings
#   scripts/publish-library.sh --unpublished --keep-audio   do not delete Pi audio afterwards
#
# The admin PIN is read from $STUDYBOX_PIN_FILE (default ~/.studybox-admin-pin, must be chmod 600)
# or typed at a prompt. It is sent to the Pi over SSH stdin only: never in argv, the repo or logs.
set -euo pipefail
SSH_TARGET="${STUDYBOX_SSH:-studybox@studybox.local}"
SSH_KEY="${STUDYBOX_KEY:-$HOME/.ssh/id_ubuntu}"
PIN_FILE="${STUDYBOX_PIN_FILE:-$HOME/.studybox-admin-pin}"

if [ -f "$PIN_FILE" ]; then
  [ "$(stat -f %Lp "$PIN_FILE" 2>/dev/null || stat -c %a "$PIN_FILE")" = "600" ] || { echo "Refusing: $PIN_FILE must be chmod 600" >&2; exit 1; }
  PIN="$(head -n1 "$PIN_FILE")"
else
  read -rsp "StudyBox admin PIN: " PIN; echo
fi
[ -n "$PIN" ] || { echo "No PIN" >&2; exit 1; }
[ "$#" -gt 0 ] || { sed -n '2,9p' "$0"; exit 1; }

IFS= read -r -d '' REMOTE_SCRIPT <<'REMOTE' || true
set -uo pipefail
read -r PIN
API=http://127.0.0.1:4000/api
LIB=/var/lib/studybox/library
STATE=/var/lib/studybox/cloud-sync/state.json
KEEP=0; ALL=0; IDS=()
for a in "$@"; do case "$a" in --keep-audio) KEEP=1;; --unpublished) ALL=1;; *) IDS+=("$a");; esac; done
TOKEN=$(printf '{"pin":"%s"}' "$PIN" | curl -sf -H 'Content-Type: application/json' --data @- $API/admin/login | python3 -c 'import sys,json;print(json.load(sys.stdin)["token"])') || { echo "Login failed (wrong PIN?)"; exit 1; }
unset PIN
AUTH="Authorization: Bearer $TOKEN"
if [ "$ALL" = 1 ]; then
  mapfile -t IDS < <(curl -sf -H "$AUTH" $API/library/export | python3 -c '
import sys,json
st=json.load(open("'$STATE'"))
pub=st.get("publications",{})
for d in json.load(sys.stdin)["documents"]:
    if d.get("status")=="completed" and pub.get(d["recordingId"],{}).get("status")!="published": print(d["recordingId"])')
fi
echo "${#IDS[@]} recording(s) to publish"
ok=0; fail=0
for ID in "${IDS[@]}"; do
  echo "== $ID"
  curl -sf -X POST -H "$AUTH" $API/library/$ID/publish >/dev/null || { echo "  publish request failed"; fail=$((fail+1)); continue; }
  s=""
  for i in $(seq 1 90); do
    s=$(curl -sf -H "$AUTH" $API/library/$ID/publication-status || true)
    grep -q '"publishing"' <<<"$s" || break
    sleep 10
  done
  if ! grep -q '"published"' <<<"$s"; then echo "  NOT published: $s"; fail=$((fail+1)); continue; fi
  # Only free local audio once the cloud copy is recorded as uploaded to S3.
  if python3 - "$ID" "$STATE" <<'PY'
import sys,json
a=json.load(open(sys.argv[2])).get("documents",{}).get(sys.argv[1],{}).get("audioAsset") or {}
sys.exit(0 if a.get("archiveProvider")=="s3" and a.get("archiveKey") and a.get("archiveEtag") else 1)
PY
  then
    if [ "$KEEP" = 0 ]; then
      n=$(find "$LIB/$ID" -maxdepth 1 -type f \( -name 'chunk-*.m4a' -o -name '*.wav' -o -name '*.mp3' \) -print -delete | wc -l)
      echo "  published; cloud copy confirmed; removed $n local audio file(s)"
    else echo "  published; cloud copy confirmed; local audio kept"; fi
    ok=$((ok+1))
  else
    echo "  published but cloud audio asset NOT confirmed; local audio kept"; fail=$((fail+1))
  fi
done
echo "Done: $ok ok, $fail need attention"
REMOTE
# The program travels in the command line (no secrets in it); only the PIN goes through stdin.
QUOTED_ARGS=""; for a in "$@"; do QUOTED_ARGS+=" $(printf '%q' "$a")"; done
printf '%s\n' "$PIN" | ssh -i "$SSH_KEY" "$SSH_TARGET" "bash -c $(printf '%q' "$REMOTE_SCRIPT") publish-library$QUOTED_ARGS"
