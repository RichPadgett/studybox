#!/usr/bin/env bash
# Deploy to the Pi: pull origin/main on the Pi, install deps if the lockfile changed,
# refresh systemd units if they changed, restart services, check API health.
# Usage: scripts/deploy-pi.sh            (from the Mac: commit + push first)
#        ssh studybox@studybox.local /opt/studybox/scripts/deploy-pi.sh --on-pi
set -euo pipefail
HOST="${STUDYBOX_HOST:-studybox@studybox.local}"
KEY="${STUDYBOX_KEY:-$HOME/.ssh/id_ubuntu}"
if [ "${1:-}" != "--on-pi" ]; then
  [ -z "$(git status --porcelain --untracked-files=no)" ] || { echo "Uncommitted changes; commit first." >&2; exit 1; }
  git fetch -q origin main
  [ "$(git rev-parse HEAD)" = "$(git rev-parse origin/main)" ] || { echo "Local main is not pushed; push first." >&2; exit 1; }
  exec ssh -i "$KEY" "$HOST" /opt/studybox/scripts/deploy-pi.sh --on-pi
fi
cd /opt/studybox
before=$(git rev-parse HEAD)
git pull --ff-only origin main
after=$(git rev-parse HEAD)
[ "$before" = "$after" ] && { echo "Already up to date ($after)"; exit 0; }
changed=$(git diff --name-only "$before" "$after")
echo "$changed" | grep -q '^package-lock.json$' && npm ci --no-audit --no-fund
if echo "$changed" | grep -q '^deploy/systemd/'; then
  for f in $(echo "$changed" | grep '^deploy/systemd/[^/]*\.\(service\|timer\)$'); do sudo -n install -m644 "$f" /etc/systemd/system/; done
  sudo -n systemctl daemon-reload
fi
npm run build -w @studybox/shared >/dev/null
sudo -n systemctl restart studybox-api studybox-web
sleep 5
systemctl is-active studybox-api studybox-web
echo "Deployed $before -> $after"
