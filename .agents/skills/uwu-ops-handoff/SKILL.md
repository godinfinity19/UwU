---
name: uwu-ops-handoff
description: Use for UwUMat9 Contabo allocations, Rust Ops, host enrollment, managed versus customer Root transitions, clean reset, server reconciliation and provider costs.
---

# Keep one authority per server generation

- Reconcile ADR-080, ADR-081, PRD-11 and W-31 against live branch decisions. OVH is the company target. Managed customer slots stay on Contabo. Reuse a paid slot across compatible installations. Company infrastructure commands belong to Rust Ops. Keep product workflows out of the privileged control path.
- Classify read, reversible command, billed operation and destructive operation. Map desired and actual state. A timeout after submission is unknown. Require verified correlation or operator reconciliation before another attempt. Test on a fake provider first. No paid or destructive call is implicit in a task to write code.
- Make managed and customer Root mutually exclusive before any SSH, rescue, console or password-reset path. Treat handoff as server-wide. Require owner reauthentication and bind the action to exact server, revision, generation and time. Freeze issuance, drain, reconcile remote schedules and account for every install. Save the approved checkpoint outside the VPS and revoke old management access.
- Respect the current rule on clean customer installation and transfer rights. Root can copy everything local. No automatic repair, backup scrape or enrollment during self-management. Use a separate limited grant for paid remote functions. Hosting charges, subscription grants and management mode stay independent.
- On return require export opportunity and explicit wipe consent. Use provider-controlled reinstallation and fresh agent identity. Never rely on a reboot or a Root-controlled local restore. Confirm old identities fail, reconcile publication history and wait for explicit resume.
- Exercise competing owners, replay, expired lease, stale agent, provider timeout, reboot, interrupted reimage and refused approval. Record a safe pending state and one non-destructive next action per ambiguity.

Verify provider behavior with the [Contabo API](https://api.contabo.com/) and [reinstall guidance](https://help.contabo.com/en/support/solutions/articles/103000271913-how-do-i-reinstall-my-contabo-server-).
