#!/usr/bin/env bash
# What must hold on the host of a rehearsal, one line for each: run as Root by systemd at every boot (`stand.sh`), so a
# machine nobody can sign in to says it on its console, and in `journalctl --unit uwu-rehearsal-look`.
#
# USAGE  bash look.sh [<part>...]   first_boot: what the first boot left, once it has come to its end; releases: what
#                                   eight releases do, which it issues; is_cut_short: what a ninth does up to where
#                                   `run.sh` cuts the power, and goes_on_after_the_cut; still_runs: what an earlier
#                                   boot installed; outlives_the_agent: the same with the agent taken away, where it
#                                   asks for nothing. With none, what this boot is for
set -uo pipefail

HERE=$(cd "$(dirname "$0")" && pwd)
COMPONENTS=(engine media vault-runtime)
ENGINE=uwu-engine-n8n-1
# the container the agent asks of each, and where
declare -A CONTAINER=([engine]=$ENGINE [media]=uwu-media-media-1)
declare -A DOOR=([engine]=5678/healthz/readiness [media]=8080/healthz)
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

# waits <seconds> <command…> for it to be so
waits() {
  local left=$1
  shift
  until "$@"; do
    [ "$((left -= 1))" -gt 0 ] || return 1
    sleep 1
  done
}

# Whether a unit has said it since it last started.
has_said() {
  local started
  started=$(systemctl show --value --property InvocationID "$1.service")
  journalctl --output cat "_SYSTEMD_INVOCATION_ID=$started" | grep --quiet --fixed-strings "$2"
}

# says <unit> <words> <seconds>
says() {
  waits "$3" has_said "$1" "$2" && return
  journalctl --output cat --lines 20 --unit uwu-agent.service --unit 'uwu-fetch@*' --unit 'uwu-install@*' --unit 'uwu-component@*'
  return 1
}

# What the door heard: the agent asks within seconds of its own start.
heard() { says uwu-rehearsal-door "$@"; }

# As the agent's own user. A question nobody is there to answer would wait for ever.
as_agent() { timeout 30 runuser --user uwu-agent -- "$@"; }

# Taken up by the service manager, whatever comes of it: a unit nothing was handed to yet fails by itself.
is_granted_its_twelve() {
  local component asked said
  for component in "${COMPONENTS[@]}"; do
    for asked in "start uwu-fetch@$component" "start uwu-install@$component" "reload-or-restart uwu-component@$component" \
      "restart uwu-component@$component"; do
      # shellcheck disable=SC2086 # two words
      said=$(as_agent systemctl --no-ask-password $asked.service 2>&1) && continue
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
    case $said in
      granted* | *'timed out'*) ;;
      *denied*) continue ;;
      # nothing hands this machine its document any more, so cloud-init is off and wrote nothing at this boot
      *' /run/cloud-init/'*'No such file'*) [ -e /run/cloud-init/disabled ] && continue ;;
    esac
    echo "$asked: $said"
    granted=1
  done <<'ASKED'
systemctl --no-ask-password stop uwu-fetch@engine.service
systemctl --no-ask-password start uwu-fetch@other.service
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
cat /etc/uwu-agent/registry.json
cat /var/lib/cloud/instance/user-data.txt
cat /run/cloud-init/combined-cloud-config.json
touch /etc/systemd/system/uwu-install@engine.service
touch /var/lib/uwu-stacks/engine.env
ASKED
  return "$granted"
}

# As containerd itself reads its settings, in the one table that counts: it passes over what it does not know.
is_told_to_sync() { containerd config dump | sed -n '/v1\.diff-service/,/^$/p' | grep --quiet 'sync_fs = true'; }

# As long as the agent gives a component to come up, which a machine slower than a server says in a drop-in.
patience() {
  systemctl show --value --property Environment uwu-agent.service | tr ' ' '\n' | sed -n 's/^UWU_PATIENCE_SECONDS=//p'
}

# A release may take the twenty minutes of its image (`uwu-fetch@.service`), then all its component has to come up.
release_ends_within() { echo $((1320 + $(patience))); }

# The agent asks within seconds of its start, but for one the power left in the middle of a release: it ends that first.
# One that is stuck reads the same here, and is only waited for longer.
asks_within() {
  case $(tail --lines 1 /var/lib/uwu-agent/journal 2>/dev/null) in
    '' | 'healthy '* | 'rolled-back '*) echo 60 ;;
    *) release_ends_within ;;
  esac
}

# Its packages may be slow to come and its power may be cut: it goes on until it says that it is over.
ends() {
  waits 3600 test -e /etc/uwu-agent/ready && return
  journalctl --output cat --lines 40 --unit uwu-first-boot.service
  return 1
}

is_no_longer_waited_for() { ! findmnt --noheadings --output OPTIONS / | tr ',' '\n' | grep --line-regexp sync; }

# A provider gave an account a password (`run.sh`): it was there to be locked, and nothing listens where SSH would.
lets_nobody_in() {
  grep --extended-regexp '^[^:]*:[^!*]' /etc/shadow | cut --delimiter=: --fields=1 | sed 's/$/ has a password/' | grep . && return 1
  grep --quiet '^admin:!\$' /etc/shadow || { echo 'admin was given none'; return 1; }
  ! (exec 3<> /dev/tcp/127.0.0.1/22) 2>/dev/null || { echo 'SSH answers'; return 1; }
}

part_first_boot() {
  shows 'the first boot comes to its end' ends
  shows 'the disk is no longer waited for' is_no_longer_waited_for
  shows 'Docker answers, and Compose is there' docker compose ls
  shows 'an image is on the disk before Docker says it is there' is_told_to_sync
  shows 'nobody signs in, whatever the provider gave out' lets_nobody_in
  shows 'the agent runs' systemctl is-active uwu-agent.service
  shows 'the door let it in, and it asked for its newest release' heard '"ask": "newest"' "$(asks_within)"
  shows 'its user is granted the twelve requests of its rule' is_granted_its_twelve
  shows 'its user is refused all else, Docker and what Root was brought included' is_refused_all_else
}

# The agent asks as it starts, and otherwise within five minutes.
issues() { python3 "$HERE/release.py" "$@" && systemctl restart uwu-agent.service; }

is_well() { curl --silent --fail --output /dev/null "http://127.0.0.1:${DOOR[$1]}"; }

# answers <component> [<seconds>], or as long as the agent would give it
answers() {
  waits "${2:-$(patience)}" is_well "$1" && return
  docker ps --all
  journalctl --output cat --lines 20 --unit "uwu-component@$1.service"
  return 1
}

# image_that_is <what it is there for> (`variants.py`)
image_that_is() { python3 -c 'import json, sys; print(json.load(open(sys.argv[1]))[sys.argv[2]])' "$HERE/images/digests.json" "$1"; }

# runs <component> <what its image is there for>, at the loopback alone
runs() {
  local port=${DOOR[$1]%%/*} image bound
  image=$(docker inspect --format '{{.Config.Image}}' "${CONTAINER[$1]}") && bound=$(docker port "${CONTAINER[$1]}") || return 1
  echo "$image at $bound"
  [ "${image##*@}" = "$(image_that_is "$2")" ] && [ "$bound" = "$port/tcp -> 127.0.0.1:$port" ]
}

# is_off <component>, as one is that the release of its host does not name
is_off() {
  local left
  left=$(docker compose --project-name "uwu-$1" ps --quiet) || return 1
  echo "$left"
  [ -z "$left" ] && [ ! -e "/var/lib/uwu-stacks/$1.env" ]
}

# With a key of its own it would make another once a power cut took its settings, and open nothing it had sealed.
seals_with_the_key_it_was_given() {
  docker exec "$ENGINE" cat /home/node/.n8n/config | grep --quiet --fixed-strings --file /var/lib/uwu-stacks/keys/engine.key
}

# The container, and when it last started: another of either is a customer's engine that was stopped.
running() { docker inspect --format '{{.Id}} {{.State.StartedAt}}' "$ENGINE"; }
is_untouched_since() { [ "$(running)" = "$1" ]; }
was_started_since() { ! is_untouched_since "$1"; }

# As an engine that hangs does: it still takes a connection, and answers nothing.
stands_still() { docker top "$ENGINE" -eo pid | tail --lines +2 | xargs kill -STOP; }

sent_to_one_that_hangs() { stands_still && issues "$@"; }

is_not_begun() { ! grep "^begun r$1 " /var/lib/uwu-agent/journal; }

# stands <the id of a run> <how>, as n8n says it
stands() { [ "$(python3 "$HERE/work.py" stand "$1")" = "$2" ]; }

# A customer's work, from its webhook to its end.
does_work() {
  local run
  run=$(python3 "$HERE/work.py" begin 1) && waits 60 stands "$run" success
}

part_bring_images() { shows 'the images its releases run are kept for the registry' sh "$HERE/images.sh" "$HERE/images"; }

# A release that changes what the engine runs, at a moment when a customer's work is under way: its images come, and
# nothing of it is begun before that work has ended.
a_release_waits_for_work() {
  local since run
  since=$(running)
  touch "$HERE/busy"
  shows 'a release of another image is issued' issues 2 another
  shows 'its image is brought first' says uwu-agent '"event":"release_brought"' "$(release_ends_within)"
  run=$(python3 "$HERE/work.py" begin 25 25)
  shows 'work of the customer is under way' stands "$run" running
  shows 'it ends well' waits 90 stands "$run" success
  shows 'nothing was begun before it had' is_not_begun 2
  shows 'nor was the engine stopped' is_untouched_since "$since"
  rm "$HERE/busy"
  shows 'the agent asks again by itself, and the product hears it is well' \
    heard '"release": 2, "ended": "healthy"' $((300 + $(release_ends_within)))
  shows 'the engine runs as released' runs engine another
  shows 'what was done before is still known to it' stands "$run" success
}

# A release that moves the engine's data on and brings a media service that never answers, issued while the registry is
# down. The version before does not start on that data, so the engine, which works, runs on, and the rest goes back.
an_engine_that_moved_on_stays() {
  local since run
  since=$(running)
  run=$(python3 "$HERE/work.py" begin 0)
  touch "$HERE/registry-down"
  shows 'a release of a later version is issued while the registry is down' issues 3 later mute
  shows 'its images do not come, and the log says what the service manager answered' \
    says uwu-agent '"why":"images","answer":"Job for uwu-fetch@engine.service failed' 300
  shows 'it is not begun without them' is_not_begun 3
  shows 'nor was the engine stopped' is_untouched_since "$since"
  rm "$HERE/registry-down"
  shows 'once the registry is up it is begun, its media service never answers, and the product hears it is stuck' \
    heard '"release": 3, "ended": "stuck"' $((300 + $(patience) + $(release_ends_within)))
  shows 'the media service left again' is_off media
  shows 'the engine runs on in the later version' runs engine later
  shows 'it answers' answers engine
  shows 'what was done before is still known to it' stands "$run" success
  shows 'and new work is done' does_work
  since=$(running)
  shows 'a release of the version before is issued' issues 4 another
  shows 'it is refused, and the product hears why' heard '"release": 4, "ended": "refused", "why": "incompatible"' 60
  shows 'nothing ran for it' is_untouched_since "$since"
}

an_engine_that_hangs_is_started_anew() {
  local since
  since=$(running)
  shows 'an engine that hangs is sent a release of the image it runs, with a media service' \
    sent_to_one_that_hangs 5 later media
  shows 'which has it started anew, and the product hears it is well' \
    heard '"release": 5, "ended": "healthy"' "$(release_ends_within)"
  shows 'it was started for it' was_started_since "$since"
  shows 'its database is ready again' answers engine
  shows 'the media service runs as released, at the loopback alone' runs media media
}

# A release of the image the engine runs, which is not stopped for it, on or back.
a_release_is_taken_back() {
  local since
  since=$(running)
  shows 'a release with a media service that never answers is issued' issues 6 later mute
  shows 'it is taken back, and the product hears of it' \
    heard '"release": 6, "ended": "rolled_back"' $(($(patience) + $(release_ends_within)))
  shows 'the media service is what it was before it' runs media media
  shows 'it answers' answers media
  shows 'the engine was not stopped for any of it' is_untouched_since "$since"
}

# As when somebody clears away what no container runs.
loses_the_image_of() {
  local image
  image=$(docker inspect --format '{{.Config.Image}}' "${CONTAINER[media]}") || return 1
  docker image rm "${image%@*}@$(image_that_is "$1")"
}

# Of a release that ended a unit would take it, whenever it starts by itself.
is_told_of_nothing() { ! compgen -G '/run/uwu-stacks/*.env'; }

# A release that fails for good before its engine is started on it: while it waits for work, the image of its media
# service is lost again, and the registry goes down.
a_release_that_never_came_to_its_engine_is_taken_back() {
  local since
  since=$(running)
  touch "$HERE/busy"
  shows 'a release of another engine and another media service is issued' issues 7 broken mute
  shows 'its images are brought' says uwu-agent '"event":"release_brought"' "$(release_ends_within)"
  touch "$HERE/registry-down"
  shows 'that of its media service is lost while it waits' loses_the_image_of mute
  rm "$HERE/busy"
  shows 'it is begun, and the images of its media service do not come' \
    says uwu-agent '"why":"step","answer":"Job for uwu-fetch@media.service failed' 300
  shows 'its engine has not been told of it, nor has any other' is_told_of_nothing
  shows 'the product hears that it is taken back' \
    heard '"release": 7, "ended": "rolled_back"' $((300 + $(patience) + $(release_ends_within)))
  rm "$HERE/registry-down"
  shows 'the engine was not stopped for any of it' is_untouched_since "$since"
  shows 'the media service is what it was before it' runs media media
}

part_releases() {
  local since
  shows 'a release is issued' issues 1 first
  shows 'it brings the engine, and the product hears it is well' \
    heard '"release": 1, "ended": "healthy"' "$(release_ends_within)"
  shows 'the engine runs as released, at the loopback alone' runs engine first
  shows 'its database is ready' answers engine
  shows 'it seals with the key its host made for it' seals_with_the_key_it_was_given
  shows 'a customer has work for it' python3 "$HERE/work.py" ready
  a_release_waits_for_work
  an_engine_that_moved_on_stays
  an_engine_that_hangs_is_started_anew
  a_release_is_taken_back
  a_release_that_never_came_to_its_engine_is_taken_back
  since=$(running)
  shows 'a release of another signer is issued' issues 8 later media --seed "$(printf '%064d' 0)"
  shows 'it is refused, and the product hears why' heard '"release": 8, "ended": "refused", "why": "unsigned"' 60
  shows 'nothing ran for it' is_untouched_since "$since"
  echo "facts  AppArmor: $(docker inspect --format '{{.AppArmorProfile}}' "$ENGINE"); cgroup $(docker info --format '{{.CgroupVersion}}')"
  echo "facts  $(docker stats --no-stream --format '{{.Name}}: {{.MemUsage}}, {{.PIDs}} processes' "$ENGINE")"
}

# A release whose engine Docker cannot start, after its first try and with more of them to come. The agent is kept from
# the next boot, so that what that starts by itself can be seen.
part_is_cut_short() {
  python3 "$HERE/work.py" begin 0 > "$HERE/cut-short"
  shows 'a release whose engine cannot be started is issued' issues 9 broken media
  shows 'Docker does not start it, as the log of its unit says' \
    says uwu-component@engine '"event":"not_started"' "$(release_ends_within)"
  shows 'the agent hears of it, and will try again' says uwu-agent 'engine was not started by what the release says' 60
  systemctl disable --quiet uwu-agent.service
}

part_goes_on_after_the_cut() {
  shows 'the boot starts an engine by itself' runs_by_itself engine
  shows 'in the version that ran before that release' runs engine later
  systemctl enable --quiet --now uwu-agent.service
  shows 'the agent goes on with it, and the product hears that it is taken back' \
    heard '"release": 9, "ended": "rolled_back"' $(($(patience) + $(release_ends_within)))
  shows 'the engine still runs in the version before' runs engine later
  shows 'it answers' answers engine
  shows 'what was done before is still known to it' stands "$(cat "$HERE/cut-short")" success
  shows 'and new work is done' does_work
  rm "$HERE/cut-short"
}

is_not_done_again() { [ "$(systemctl show --value --property ConditionResult uwu-first-boot.service)" = no ]; }

docker_s_process() { systemctl show --value --property MainPID docker.service; }
is_up_since() { [ "$(docker_s_process)" != "$1" ] && systemctl is-active --quiet docker.service; }

# As the kernel ends it when memory runs out. Its own unit starts it again, once everything that is a part of it has
# stopped, and it ends what it ran before.
dies_and_comes_back() {
  local died
  died=$(docker_s_process)
  kill -KILL "$died" && waits 90 is_up_since "$died"
}

# while_its_port_is_taken <command…> by somebody else's program, until the command has ended
while_its_port_is_taken() {
  local holder ended
  python3 -c 'import signal, socket; held = socket.create_server(("127.0.0.1", 5678)); signal.pause()' &
  holder=$!
  sleep 1
  "$@"
  ended=$?
  kill "$holder"
  wait "$holder" 2>/dev/null
  return "$ended"
}

is_to_be_started_again() { [ "$(systemctl show --value --property SubState uwu-component@engine.service)" = auto-restart ]; }
starts_and_fails() { systemctl start uwu-component@engine.service && waits 60 is_to_be_started_again; }
fails_for_its_port() { systemctl stop uwu-component@engine.service && while_its_port_is_taken starts_and_fails; }

# Docker starts by itself what it ran when the power went, and one whose port it once found taken runs without its
# network from then on (29.1): up as far as anybody can see, and reached by nobody.
is_cured_by_a_new_start() {
  docker stop "$ENGINE"
  while_its_port_is_taken docker start "$ENGINE"
  docker start "$ENGINE"
  echo "Docker started it with the port '$(docker port "$ENGINE")'"
  systemctl restart uwu-component@engine.service && answers engine
}

is_kept_from_its_port() {
  shows 'the engine starts while its port is taken, and fails' fails_for_its_port
  shows 'it comes back by itself once the port is free' answers engine
  shows 'one that Docker started without its port is cured by a new start' is_cured_by_a_new_start
}

part_still_runs() {
  shows 'nothing of the first boot is done again' is_not_done_again
  shows 'nobody signs in' lets_nobody_in
  shows 'what was installed runs again' answers engine
  shows 'and the media service beside it' answers media
  shows 'the engine seals with the same key' seals_with_the_key_it_was_given
  shows 'Docker dies and comes back within seconds' dies_and_comes_back
  shows 'the engine with it' answers engine
  shows 'and the media service' answers media
  is_kept_from_its_port
}

# What is left to start them once a server is its customer's, who took the agent away. Nothing is asked of a unit
# here, or this look would have started what it looks for.
part_outlives_the_agent() {
  shows 'the agent is gone' is_gone
  shows 'what was installed runs again without it' runs_by_itself engine
  shows 'and the media service beside it' runs_by_itself media
  shows 'the engine seals with the same key' seals_with_the_key_it_was_given
}

is_gone() { [ ! -e /usr/local/bin/uwu-agent ] && [ ! -e /etc/systemd/system/uwu-agent.service ]; }

runs_by_itself() {
  if ! waits 60 systemctl is-active --quiet "uwu-component@$1.service"; then
    systemctl status --no-pager "uwu-component@$1.service"
    return 1
  fi
  # as long as a machine slower than a server may take: the setting that says so went with the agent
  answers "$1" 900
}

if [ $# = 0 ]; then
  # the images are Docker's to bring, so not before the first boot has
  if [ ! -e "$HERE/releases/1.json" ]; then set -- first_boot bring_images releases
  elif is_gone; then set -- outlives_the_agent
  elif [ -e "$HERE/cut-short" ]; then set -- goes_on_after_the_cut
  else set -- first_boot still_runs; fi
fi
# Before any of them is looked at: a name typed wrong would be passed over, one of what only helps a part would be run
# with nothing said of what it found, and either would be said to hold.
for part in "$@"; do
  declare -F "part_$part" >/dev/null || { echo "look.sh has no part named $part" >&2; exit 2; }
done
for part in "$@"; do "part_$part"; done
[ "$missing" = 0 ] && echo "all of it holds: $*"
exit "$missing"
