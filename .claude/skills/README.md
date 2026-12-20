# Project skills: Matt Pocock's engineering pack (ADR-174)

These 17 skills are a verbatim copy of the `engineering-principles` plugin of the private marketplace
`godinfinity19/uwumat9-claude-plugins`, commit `80b33a40d873e480248d240fc535dbded7e350d8` (2026-10-26). That plugin
packages [mattpocock/skills](https://github.com/mattpocock/skills), MIT licence (`LICENSE-mattpocock-skills`, kept
whole).

**Why they are here:** Claude Code discovers `.claude/skills/` on every machine and in cloud sessions. So an agent on
any account, a teammate's included, has them without installing anything. The owner's order of 2026-12-20 makes them
mandatory before every step (`CLAUDE.md` §15).

**Rules:**
- **Do not edit them here.** An update is a deliberate copy of a newer marketplace commit, recorded in this file.
- The house skills stay in `.agents/skills/` (ADR-092).
- On the owner's machine these skills also come as a plugin, so the listing shows them twice. That is expected.
