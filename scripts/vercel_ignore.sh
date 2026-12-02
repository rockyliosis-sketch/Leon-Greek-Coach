#!/usr/bin/env bash
# Vercel Ignored Build Step:
#   exit 0 -> skip build (no redundant 104 MB deployment snapshot)
#   exit 1 -> proceed with build

# 1. Never build non-main branches (zero Preview deployments)
if [ "${VERCEL_GIT_COMMIT_REF:-}" != "main" ]; then
  echo "Skipping Vercel build: non-main branch (${VERCEL_GIT_COMMIT_REF:-unknown})"
  exit 0
fi

# 2. Fail-safe: if previous deployed SHA is missing or not in shallow clone, build normally
if [ -z "${VERCEL_GIT_PREVIOUS_SHA:-}" ] || ! git cat-file -e "${VERCEL_GIT_PREVIOUS_SHA}^{commit}" 2>/dev/null; then
  echo "Proceeding with Vercel build: no previous commit baseline available"
  exit 1
fi

# 3. Skip build if only docs/notes/scripts outside frontend/, api/, vercel.json changed
if git diff --quiet "${VERCEL_GIT_PREVIOUS_SHA}" HEAD -- frontend/ api/ vercel.json; then
  echo "Skipping Vercel build: no changes in frontend/, api/, or vercel.json"
  exit 0
fi

echo "Proceeding with Vercel build: detected changes in frontend/, api/, or vercel.json"
exit 1
