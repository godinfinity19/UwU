# Triage Labels

The skills speak in terms of five canonical triage roles. This file maps those roles to the strings used in this repo's tracker, `ISSUES.md`.

| Label in mattpocock/skills | Label in our tracker | Meaning                                  |
| -------------------------- | -------------------- | ---------------------------------------- |
| `needs-triage`             | `needs-triage`       | Maintainer needs to evaluate this issue  |
| `needs-info`               | `needs-info`         | Waiting on reporter for more information |
| `ready-for-agent`          | `ready-for-agent`    | Fully specified, ready for an AFK agent  |
| `ready-for-human`          | `ready-for-human`    | Requires human implementation            |
| `wontfix`                  | `wontfix`            | Will not be actioned                     |

`ISSUES.md` rows have no label column: the label is written in backticks at the start of the row's description cell, for example `` `ready-for-agent` — … ``. Changing a row's role edits that word; `wontfix` rows move to §6 as closed.

When a skill mentions a role (e.g. "apply the AFK-ready triage label"), use the corresponding label string from this table.
