# Agent Wrapped

[![npm](https://img.shields.io/npm/v/wrapped-agents?label=npx%20wrapped-agents&color=d77757)](https://www.npmjs.com/package/wrapped-agents) [![downloads](https://img.shields.io/npm/dw/wrapped-agents?color=d77757)](https://www.npmjs.com/package/wrapped-agents) [![site](https://img.shields.io/badge/site-leonardodaviti.github.io%2Fagent--wrapped-d77757)](https://leonardodaviti.github.io/agent-wrapped/)

**Your year with AI coding agents, wrapped.** A Spotify-Wrapped-style story of your 2026 with Claude Code, Codex, Cursor, Gemini CLI, Qwen Code, OpenCode, Pi and Mistral Vibe: tokens, harness and model of the year, streaks, how often you said please, how often your agent said "you're right", your agentic age, what it would have cost at API prices, and a roast written by your own agent.

It runs on your computer. **Your usage data never leaves your machine.**

## Get yours

```bash
npx wrapped-agents
```

Run it in a terminal or paste it into Claude Code, Codex, Pi or Mistral Vibe. Needs Node 18+.

Paste it into your agent and it adds a one-line roast of your year.

Also available as an [Agent Skill](SKILL.md) (`npx skills add LeonardoDaviti/agent-wrapped`) and a Claude Code plugin (`claude plugin install agent-wrapped --marketplace LeonardoDaviti/agent-wrapped`).

It opens a story in your browser. The last slide saves images for Instagram stories (1080×1920), X (1200×1600) and Reddit (1080×1350), and its QR code opens your wrap on your phone.

## What it reads

| Harness | Folder |
|---|---|
| Claude Code | `~/.claude` (history.jsonl, stats-cache.json, projects/) |
| Codex | `~/.codex` |
| Cursor *(beta)* | `Cursor/User/globalStorage/state.vscdb`, `~/.cursor/chats` (needs Node 22.5+) |
| Gemini CLI *(beta)* | `~/.gemini/tmp` |
| Qwen Code *(beta)* | `~/.qwen/projects` |
| OpenCode *(beta)* | `~/.local/share/opencode` |
| Pi | `~/.pi/agent` |
| Mistral Vibe | `~/.vibe` |

Read-only. Prompt text is counted inside the reader and never stored: credentials, paths, emails and your user/host names are dropped before anything is counted. Project names are hidden on cards by default.

Claude Code deletes transcripts after 30 days by default. To keep next year complete, set `"cleanupPeriodDays": 36500` in `~/.claude/settings.json`.

## Themes

The story wears the brand of the harness you use most, or your own theme from that harness's config. Also: wrapped, Anthropic, Claude Code, Codex, OpenCode, Pi, Hermes, Mistral Vibe (`--skin <name>`).

## Develop

Zero dependencies, Node ≥ 18. `npm test` · `node src/cli.mjs --no-open` · `node src/render.mjs test/fixtures/sample-wrapped.json`. Data flow and formats: [docs/CONTRACT.md](docs/CONTRACT.md).

[npm](https://www.npmjs.com/package/wrapped-agents) · [site](https://leonardodaviti.github.io/agent-wrapped/) · MIT · logos are trademarks of their owners, used to name the harnesses.
