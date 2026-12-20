#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
export PATH="/Applications/Docker.app/Contents/Resources/bin:$PATH"
export PYTHONPATH="$(cd .. && pwd)"
source ../.venv/bin/activate
umask 077
if [[ ! -s .env ]]; then
  echo "DEMO_DB_PASSWORD=$(openssl rand -hex 24)" > .env
fi
export RELAY_TOKEN="$(python -c 'import secrets; print(secrets.token_urlsafe(40))')"
if [[ ! -e staging.json && ! -e pilot.override.yaml ]]; then
  printf 'gitea\ngitea-demo\n3000\n/api/v1/version\nversion\n250\n' | python -m connector.setup compose.yaml
fi
docker compose -p gitea-demo -f compose.yaml -f pilot.override.yaml up -d gitea pilot-relay
echo 'Checking Gitea through the relay...'
curl --retry 20 --retry-delay 2 --retry-all-errors --max-time 4 -fsS http://127.0.0.1:18980/api/v1/version
echo
python - <<'PY'
from connector.compose import Policy, Compose
from pathlib import Path
app = Compose(Policy.model_validate_json(Path("staging.json").read_text()), Path("compose.yaml").resolve())
app.overlays = ["pilot.override.yaml"]
app.discover()
print("Local staging checks passed.")
PY
if [[ "${1:-}" == --check ]]; then exit 0; fi
app_id="${1:-}"
while [[ ! "$app_id" =~ ^[a-f0-9]{24}$ ]]; do
  read -r -p 'Paste the 24-character app ID after /api/apps/ in dashboard Step 4: ' app_id
done
read -rs -p 'Paste connector token here before recording, then press Return (hidden): ' PILOT_TOKEN
echo
[[ -n "$PILOT_TOKEN" ]] || exit 1
export PILOT_TOKEN
if [[ "${2:-}" == local ]]; then
  exec python -m connector compose.yaml staging.json --overlay pilot.override.yaml --share-paths --connect "http://127.0.0.1:8090/api/apps/$app_id"
fi
exec python -m connector compose.yaml staging.json --overlay pilot.override.yaml --connect "https://chaospilot-production-b97cffab.up.railway.app/api/apps/$app_id"
