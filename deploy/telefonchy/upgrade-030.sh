#!/bin/bash
# One-host rollout: preserve all data and keep the previous deployment available.
set -euo pipefail
umask 077
root=/opt/taskorbit-board
private=$root/private/upgrade-20261202-030
site=/www/server/panel/vhost/nginx/board.telef.ir.conf
nginx=/www/server/nginx/sbin/nginx
compose=(docker compose --project-directory "$root" -f "$root/docker-compose.yaml")
volume=$(docker volume inspect taskorbit-board-data --format '{{.Mountpoint}}')
[ -f "$private/probe-before.json" ]
[ -f "$root/releases/0.3.0-20261202/compat/app.mjs" ]
[ "$(curl -fsS http://127.0.0.1:14310/api/health | python3 -c 'import json,sys; print(json.load(sys.stdin)["version"])')" = 0.3.0 ]
[ ! -e "$private/production-started" ]
cp "$root/docker-compose.yaml" "$private/docker-compose.before.yaml"
cp "$site" "$private/nginx.before.conf"
docker inspect taskorbit-board --format '{{.Image}}' > "$private/previous-image.txt"
success=0
rollback() {
 status=$?
 if [ "$success" = 0 ]; then
  cp "$private/docker-compose.before.yaml" "$root/docker-compose.yaml"
  "${compose[@]}" up -d --no-deps taskorbit > "$private/rollback.log" 2>&1 || true
 fi
 cp "$private/nginx.before.conf" "$site"
 if ! { "$nginx" -t > "$private/nginx-check.log" 2>&1 && "$nginx" -s reload; }; then
  echo 'Nginx restoration needs attention; original site configuration is on disk.' >&2
  exit 1
 fi
 exit "$status"
}
trap rollback EXIT
python3 - "$site" <<'PY'
from pathlib import Path
import sys
p=Path(sys.argv[1]);s=p.read_text();needle='        proxy_pass http://127.0.0.1:4310;'
assert s.count(needle)==1
p.write_text(s.replace(needle,'        return 503;\n'+needle))
PY
"$nginx" -t > "$private/nginx-check.log" 2>&1
"$nginx" -s reload
"${compose[@]}" stop -t 20 taskorbit
python3 "$root/backup.py" > "$private/final-backup.json"
tar -czf "$private/data-volume-pre-upgrade.tar.gz" -C "$volume" .
python3 /var/tmp/taskorbit-sqlite-manifest.py "$volume/taskorbit.sqlite" "$private/production-before.json"
python3 - "$root/docker-compose.yaml" <<'PY'
from pathlib import Path
import sys
p=Path(sys.argv[1]);s=p.read_text()
changes={
 'ghcr.io/sajadjanat/taskorbit:v0.2.2':'ghcr.io/sajadjanat/taskorbit:v0.3.0@sha256:05b518e799eb7c397ead1d644a633503980c515b7425595f5fe59ff54344e74a',
 './app-entry.mjs:':'./releases/0.3.0-20261202/app-entry.mjs:',
 './compat/app.mjs:':'./releases/0.3.0-20261202/compat/app.mjs:',
 './compat/dist:':'./releases/0.3.0-20261202/compat/dist:',
}
for before,after in changes.items():
 assert s.count(before)==1,before
 s=s.replace(before,after)
p.write_text(s)
PY
"${compose[@]}" config --quiet
touch "$private/production-started"
"${compose[@]}" up -d --no-deps taskorbit
healthy=0
for attempt in $(seq 1 20); do
 if curl -fsS http://127.0.0.1:4310/api/health > "$private/health.json"; then healthy=1;break;fi
 sleep 2
done
[ "$healthy" = 1 ]
python3 - "$private/health.json" <<'PY'
import json,sys
assert json.load(open(sys.argv[1]))['version']=='0.3.0'
PY
python3 /var/tmp/taskorbit-sqlite-manifest.py "$volume/taskorbit.sqlite" "$private/production-before.json" --verify | tee "$private/production-preservation.json"
[ "$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:4310/api/workspaces)" = 401 ]
[ "$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:4310/migration)" = 401 ]
success=1
echo 'TaskOrbit 0.3.0 upgraded; complete existing-data manifest preserved.'
