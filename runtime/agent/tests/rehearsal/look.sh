#!/usr/bin/env bash
# What the first boot left on this host, one line for each thing that must hold: run as Root. The rehearsal's document
# runs it last, so a machine nobody can sign in to says it on its console and in /var/log/cloud-init-output.log.
#
# USAGE  bash look.sh
set -uo pipefail

COMPONENTS=(engine media vault-runtime)
missing=0

# shows <what holds> <command…>
shows() {
  local what=$1 said
  shift
  if said=$("$@" 2>&1); then
    echo "ok  $what"
  else
    echo "FAILED: $what"
    printf '%s\n' "$said" | sed 's/^/      /'
    missing=1
  fi
}

# What the door heard since it last stood up, waited for: the agent asks within seconds of its own start.
heard() {
  local stood
  stood=$(systemctl show --value --property InvocationID uwu-rehearsal-door.service)
  for _ in $(seq 60); do
    if journalctl --output cat "_SYSTEMD_INVOCATION_ID=$stood" | grep --quiet --fixed-strings "$1"; then return; fi
    sleep 1
  done
  journalctl --unit uwu-agent.service --output cat --lines 5
  return 1
}

# As the agent's own user. A question nobody is there to answer would wait for ever.
as_agent() { timeout 30 runuser --user uwu-agent -- "$@"; }

# Taken up by the service manager, whatever comes of it: a unit nothing was handed to yet fails by itself.
is_granted_its_six() {
  local component asked said
  for component in "${COMPONENTS[@]}"; do
    for asked in "start uwu-install@$component.service" "restart uwu-component@$component.service"; do
      # shellcheck disable=SC2086 # two words
      said=$(as_agent systemctl --no-ask-password $asked 2>&1) && continue
      case $said in 'Job for '*) ;; *) echo "$asked: $said"; return 1 ;; esac
    done
  done
}

# Whatever else could be asked for in the words of the rule, and what would give the host away.
is_refused_all_else() {
  local asked said granted=0
  while read -r asked; do
    # shellcheck disable=SC2086 # a command's words
    said=$(as_agent $asked 2>&1) && said="granted $said"
    case $said in granted* | *'timed out'*) ;; *denied*) continue ;; esac
    echo "$asked: $said"
    granted=1
  done <<'ASKED'
systemctl --no-ask-password stop uwu-install@engine.service
systemctl --no-ask-password start uwu-install@other.service
systemctl --no-ask-password start uwu-component@engine.service
systemctl --no-ask-password stop uwu-component@engine.service
systemctl --no-ask-password stop uwu-agent.service
systemctl --no-ask-password stop docker.service
systemctl --no-ask-password restart docker.service
systemctl --no-ask-password kill docker.service
systemctl --no-ask-password set-property docker.service CPUWeight=10
systemctl --no-ask-password enable docker.service
systemctl --no-ask-password daemon-reload
systemctl --no-ask-password set-environment DOCKER_HOST=tcp://127.0.0.1:1
systemctl --no-ask-password reboot
systemd-run --no-ask-password --unit=uwu-install@engine.service id
systemd-run --no-ask-password --unit=uwu-component@media.service id
docker ps
cat /etc/uwu-agent/enrollment.json
touch /etc/systemd/system/uwu-install@engine.service
touch /var/lib/uwu-stacks/engine.env
ASKED
  return "$granted"
}

shows 'Docker answers, and Compose is there' docker compose ls
shows 'the agent runs' systemctl is-active uwu-agent.service
shows 'the door let it in, and it asked for its newest release' heard '"ask": "newest"'
shows 'its user is granted the six requests of its rule' is_granted_its_six
shows 'its user is refused all else, Docker and its own token included' is_refused_all_else
exit "$missing"
