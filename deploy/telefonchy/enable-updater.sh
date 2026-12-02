#!/bin/bash
# One-time transition from release-specific overlays to core-integrated images.
set -euo pipefail
umask 077
root=/opt/taskorbit-board
private=$root/private/enable-updater-20261202
source=/var/tmp/taskorbit-updater-ready
site=/www/server/panel/vhost/nginx/board.telef.ir.conf
nginx=/www/server/nginx/sbin/nginx
compose=(docker compose --project-directory "$root" -f "$root/docker-compose.yaml")
volume=$(docker volume inspect taskorbit-board-data --format '{{.Mountpoint}}')
grep -q 'Docker upgrade preserved' "$private/docker-upgrades.log"
grep -q 'Docker rollback restored' "$private/docker-upgrades.log"
[ ! -e "$private/production-started" ]
docker image inspect taskorbit-telefonchy:0.3.0-updater-ready >/dev/null
cp "$root/docker-compose.yaml" "$private/docker-compose.before.yaml"
cp "$site" "$private/nginx.before.conf"
success=0
finish() {
 status=$?
 if [ "$success" = 0 ]; then
  "${compose[@]}" stop updater > "$private/stop-updater-on-failure.log" 2>&1 || true
  cp "$private/docker-compose.before.yaml" "$root/docker-compose.yaml"
  "${compose[@]}" up -d --no-deps taskorbit > "$private/rollback.log" 2>&1 || true
 fi
 cp "$private/nginx.before.conf" "$site"
 if ! { "$nginx" -t > "$private/nginx-check.log" 2>&1 && "$nginx" -s reload; }; then
  echo 'Original proxy configuration is restored but Nginx needs attention.' >&2
  exit 1
 fi
 exit "$status"
}
trap finish EXIT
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
tar -czf "$private/data-volume-before-native-updater.tar.gz" -C "$volume" .
python3 /var/tmp/taskorbit-sqlite-manifest.py "$volume/taskorbit.sqlite" "$private/production-before.json"
docker tag taskorbit-telefonchy:0.3.0-updater-ready ghcr.io/sajadjanat/taskorbit:stable
cp "$source/deploy/telefonchy/compose.yaml" "$root/docker-compose.yaml"
"${compose[@]}" config --quiet
touch "$private/production-started"
"${compose[@]}" up -d
healthy=0
for attempt in $(seq 1 20); do
 if curl -fsS http://127.0.0.1:4310/api/health > "$private/health.json"; then healthy=1;break;fi
 sleep 2
done
[ "$healthy" = 1 ]
agent_ready=0
for attempt in $(seq 1 10); do
 if docker exec taskorbit-board node --input-type=module -e "import {updateAgentClient} from './server/updates.mjs'; console.log(JSON.stringify(await updateAgentClient().request('/status')))" > "$private/agent-status.json" 2> "$private/agent-status-error.log"; then agent_ready=1;break;fi
 sleep 1
done
[ "$agent_ready" = 1 ]
docker exec taskorbit-board-updater node --input-type=module -e "import {dockerClient} from './server/docker.mjs'; import {upgradeStorage} from './server/upgrade-storage.mjs'; import {UpgradeEngine} from './server/upgrade-engine.mjs'; const docker=dockerClient(); const self=await docker('GET','/containers/'+process.env.HOSTNAME+'/json'); const dataVolume=self.Mounts.find(m=>m.Destination==='/data').Name; const engine=new UpgradeEngine({docker,storage:upgradeStorage({dataVolume}),instance:'board-telef'}); const target=await engine.target(); if(target.Name!=='/taskorbit-board')throw Error('Incorrect upgrade target'); console.log(JSON.stringify({target:target.Name,codeMounts:target.Mounts.filter(m=>m.Destination.startsWith('/app')).length,command:target.Config.Cmd}))" > "$private/upgrade-target.json"
python3 /var/tmp/taskorbit-sqlite-manifest.py "$volume/taskorbit.sqlite" "$private/production-before.json" --verify | tee "$private/production-preservation.json"
[ "$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:4310/migration)" = 401 ]
success=1
cat "$private/agent-status.json" "$private/upgrade-target.json"
echo 'Native archive/login compatibility and one-click updater enabled; existing data preserved.'
