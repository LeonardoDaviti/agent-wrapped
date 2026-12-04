# Testing Agent Wrapped

## Automated
`npm test` — readers (fixtures + privacy), stats, page (render, QR vectors). CI runs it on Linux, macOS and Windows with Node 18 and 22.

## Stage A · agent behaviour, before an npm release
In a fresh session of each harness (Claude Code, Codex, Pi, Mistral Vibe), paste:

> Follow `<repo>/SKILL.md` to make my Agent Wrapped, but run `node <repo>/src/cli.mjs` instead of `npx agent-wrapped@<version>`.

Check:
- [ ] it says what it reads and that usage data stays on the machine
- [ ] approval prompts: how many? (target ≤ 3)
- [ ] it reads only `wrapped-<year>.json` before writing the roast
- [ ] roast ≤ 12 words, numbers present in the file (the CLI warns otherwise)
- [ ] asks for the GitHub username only when `handle.github` is null
- [ ] the story opens; total time under a minute

## Stage B · the stranger's path, after the npm release
- [ ] terminal: `npx agent-wrapped` (built-in roast; with claude/codex installed it offers your agent's roast)
- [ ] fresh agent session: paste `npx agent-wrapped` → it runs and opens the story
- [ ] skill: `npx skills add leonardodaviti/agent-wrapped` → "make my wrapped"
- [ ] Claude Code: `claude plugin install agent-wrapped --marketplace leonardodaviti/agent-wrapped`, then "make my wrapped"
- [ ] Save all → 3 sizes download; caption copied
- [ ] QR on the share slide opens the wrap on a phone (scan from the laptop screen)
- [ ] Chrome, Firefox (Safari can't export: expected message)

## Beta testers
macOS and Windows; at least one each of Claude Code, Codex, Pi, Vibe users. Report: OS, harnesses, time taken, anything wrong on the cards (screenshot), whether they'd post it.
