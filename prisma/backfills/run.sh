#!/usr/bin/env bash
set -euo pipefail

name="${1:-}"
script="prisma/backfills/$name.js"
if [[ ! "$name" =~ ^[a-z0-9-]+$ || ! -f "$script" ]]; then
  echo "Usage: prisma/backfills/run.sh <backfill name>" >&2
  exit 1
fi

hide_users() { sed -E 's/user=[^ ]+/user=***/'; }

echo "Writing"
node "$script" --write | hide_users

echo "Checking nothing is left"
remaining="$(node "$script" | hide_users)"
echo "$remaining"
if [[ -z "$remaining" ]]; then
  echo "No users found. Is this the right database?" >&2
  exit 1
fi
if grep -Eq '=[1-9]' <<<"$remaining"; then
  echo "The backfill left rows behind." >&2
  exit 1
fi
