#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
export PATH="/Applications/Docker.app/Contents/Resources/bin:$PATH"
export PYTHONPATH="$(cd .. && pwd)"
source ../.venv/bin/activate
profile="${1:-}"
case "$profile" in
  database) port=3100 ;;
  traffic) port=18984 ;;
  *) echo 'Choose database or traffic, then an application ID or --check.'; exit 1 ;;
esac
app="${2:-}"
case "${3:-local}" in
  local) origin=http://127.0.0.1:8090 ;;
  railway) origin=https://chaospilot-production-b97cffab.up.railway.app ;;
  *) echo 'Choose local or railway.'; exit 1 ;;
esac
if [[ "$app" != --check && "$app" != --stop && ! "$app" =~ ^[a-f0-9]{24}$ ]]; then
  echo 'Supply the 24-character ID from Save access.'; exit 1
fi
export DEMO_DB_PASSWORD="$(python -c 'import secrets;print(secrets.token_hex(24))')"
umask 077
if [[ ! -s ".env.$profile" ]]; then
  printf 'DEMO_DB_PASSWORD=%s\n' "$DEMO_DB_PASSWORD" > ".env.$profile"
fi
unset DEMO_DB_PASSWORD
export RELAY_TOKEN="$(python -c 'import secrets;print(secrets.token_urlsafe(40))')"
export COMPOSE_ENV_FILES=".env.$profile"
stack=(docker compose -p "gitea-$profile" -f compose.yaml -f "$profile.yaml")
if [[ "$app" == --stop ]]; then
  "${stack[@]}" down
  exit
fi
"${stack[@]}" up -d
curl --retry 35 --retry-delay 2 --retry-all-errors --max-time 4 -fsS "http://127.0.0.1:$port/api/v1/version"
echo
if [[ "$app" == --check ]]; then
  python - "$profile" <<'PY'
import asyncio,sys
from pathlib import Path
from connector.compose import Compose,Policy
profile=sys.argv[1]
p=Policy.model_validate_json(Path(profile+".json").read_text())
adapter=Compose(p,"compose.yaml")
adapter.overlays=[profile+".yaml"]
topology=adapter.discover()
m=asyncio.run(adapter.measure(topology))
print("Normal checks:",m["passed"],"/",m["total"],"valid:",m["valid"],"relay connections:",m["connections"])
for probe,row in zip(topology["probes"],m["rows"]):
    print(probe["path"],row["status"],row["ms"],"ms",row["correct"])
sys.exit(int(not m["valid"] or m["passed"]!=m["total"]))
PY
  exit
fi
read -rs -p 'Paste connector token (hidden): ' PILOT_TOKEN
echo
[[ -n "$PILOT_TOKEN" ]] || exit 1
export PILOT_TOKEN
exec python -m connector compose.yaml "$profile.json" --overlay "$profile.yaml" --share-paths --connect "$origin/api/apps/$app"
