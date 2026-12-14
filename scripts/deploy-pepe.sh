#!/usr/bin/env bash
# Deploy the Boy's Club theme ("Pepe Hold'em") from the same source to the separate "pepe-holdem" Vercel project.
# The theme is chosen at build time via VITE_THEME (and also by hostname at runtime). Pass --preview to skip --prod.
set -euo pipefail
cd "$(dirname "$0")/.."
SCOPE=${VERCEL_SCOPE:-wei-yangs-projects-d298b4c4}
npm test
VITE_THEME=boysclub npm run build
# a separate link directory so this deploy never touches the Felt project's .vercel link
OUT=.vercel-pepe
mkdir -p "$OUT"
rsync -a --delete --exclude node_modules --exclude dist --exclude .git --exclude .vercel --exclude "$OUT" --exclude '.env*' ./ "$OUT/src-copy/"
cd "$OUT/src-copy"
mkdir -p .vercel
[ -f ../project.json ] && cp ../project.json .vercel/project.json
[ -f .vercel/project.json ] || npx -y vercel@latest link --yes --project pepe-holdem --scope "$SCOPE" >/dev/null
cp .vercel/project.json ../project.json
PROD=--prod; [ "${1:-}" = "--preview" ] && PROD=
npx -y vercel@latest deploy $PROD --yes --scope "$SCOPE" --build-env VITE_THEME=boysclub 2>&1 | grep -E 'https://|Error|error' || true
rm -f .env .env.local .env*.local
