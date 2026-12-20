---
name: uwu-build-linux
description: Use for UwUMat9 OVH Ubuntu hosts, release artifacts, Linux service boundaries, CI pipelines, Rust builds, telemetry, migration cutovers and rollback drills.
---

# Rehearse changes outside production

1. Inventory each live responsibility and trust zone. Label writer, shadow and rollback owners. Preserve existing manual release rules. Separate builds from the runtime and keep production secrets out of untrusted builds. Pin action dependencies, runtime images and build inputs. Generate artifact digests, dependency inventory and a tested prior release.
2. Validate configuration through the existing typed entry point. Define a distinct unprivileged service identity, private listeners, restricted filesystem access, protected secrets, restart budget and resource envelope per service. Bound CPU, memory, processes, logs, temp space and outbound traffic. Retain emergency recovery through a verified independent route.
3. Exercise boot, dependency delay, readiness, orderly drain, memory pressure, restart, disk exhaustion and rollback on an isolated fixture. Monitor CPU steal, event-loop lag, database pool waits, queue age, memory and egress. Validate signed upgrades and revocation of old enrollment. Keep the backup target outside the failure domain.
4. Verify the built artifact through the actual UI and relevant runtime. Rehearse a clean restore and measure loss window and recovery time. Verify public routes, headers, OAuth, sockets, limits and internal-route denial. Keep shadow workloads side-effect free.
5. Switch one writer through a guarded epoch only after approval. Roll back with another epoch and reconcile outstanding external effects. A DNS flip cannot coordinate active schedulers. Do not modify production, credentials, provider accounts or paid resources without applicable authorization.

Use [Ubuntu server security](https://documentation.ubuntu.com/server/how-to/security/) and [GitHub Actions secure use](https://docs.github.com/en/actions/reference/security/secure-use).
