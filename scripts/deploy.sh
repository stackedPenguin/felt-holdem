#!/usr/bin/env bash
# Test, then deploy to the "felt-holdem" Vercel project (Vercel builds from source). Pass --preview to skip --prod.
set -euo pipefail
cd "$(dirname "$0")/.."
SCOPE=${VERCEL_SCOPE:-wei-yangs-projects-d298b4c4}
npm test
npm run build
[ -f .vercel/project.json ] || npx -y vercel@latest link --yes --project felt-holdem --scope "$SCOPE"
PROD=--prod; [ "${1:-}" = "--preview" ] && PROD=
npx -y vercel@latest deploy $PROD --yes --scope "$SCOPE" 2>&1 | grep -E 'https://|Error|error' || true
# never keep env files the CLI may write
rm -f .env .env.local .env*.local
