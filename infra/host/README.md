# Docker on our own server

What the machine itself is told, once for everything that runs on it. Each stack says the rest in its own folder.

| File | Its place on the server | Why |
| --- | --- | --- |
| `daemon.json` | `/etc/docker/daemon.json` | A log is kept small. Docker ends its containers itself when the machine goes down (`live-restore` off). |
| `docker.service.d/uwu-stop.conf` | `/etc/systemd/system/docker.service.d/uwu-stop.conf` | The system waits until the slowest container has ended. |

`tests/stop.test.mjs` holds that wait to the stop times in the stacks' own files (`npm run deploy:test` in `app/`).

## Put in place, or changed

As root, in this folder. No container stops, and the way back is the kept file and the same last three lines:

```bash
cp -p /etc/docker/daemon.json "/root/daemon.json.$(date -u +%Y%m%dT%H%M%SZ)"
install -m 0644 daemon.json /etc/docker/daemon.json
install -D -m 0644 docker.service.d/uwu-stop.conf /etc/systemd/system/docker.service.d/uwu-stop.conf
dockerd --validate --config-file /etc/docker/daemon.json
systemctl daemon-reload && systemctl reload docker
docker info --format '{{.LiveRestoreEnabled}}'          # false
systemctl show docker -p TimeoutStopUSec                # 5min 45s
```

## What it means

- **A planned restart.** First look that no run and no send is under way: Docker ends all containers side by side, so
  the database goes at the same moment as whatever still wants it. Then `systemctl reboot`, never a `docker stop` before
  it: a container stopped by hand stays down afterwards (`unless-stopped`).
- **An update of Docker's own packages** ends every container and starts it again. It belongs to the hour of a planned
  restart, and nothing does it by itself: Docker's repository is not among those the daily updates may use.
- **The engines** are installed from outside this repository. Their file on the server says `stop_grace_period: 40s`:
  n8n lets the runs it is in the middle of finish for thirty seconds and then closes its database.
