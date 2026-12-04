---
name: agent-wrapped
description: Wrapped / year in review / recap / stats of your AI coding agents — Claude Code, Codex, Pi, Mistral Vibe. Builds a Spotify-Wrapped-style story (tokens, harness and model of the year, streak, politeness, "you're right" count, agentic age, spendings, a roast) from local logs and opens it in the browser, with shareable images for X, Instagram and Reddit. Use when the user asks for their wrapped, year in review, recap, or agent/AI coding stats. Runs locally; usage data never leaves the machine.
---

# Agent Wrapped

Build the user's year with AI coding agents, wrapped. All numbers come from the `agent-wrapped` program; you never estimate or invent a number.

## 1 · Build the stats

Run, in a terminal (read-only over the user's agent logs; writes only to the temp folder):

```bash
npx -y agent-wrapped@1.0.0 --json --no-open
```

It prints the path of `wrapped-<year>.json`. Before running, tell the user in one sentence: it reads their local agent logs (~/.claude, ~/.codex, ~/.pi, ~/.vibe) read-only and nothing about their usage leaves the machine.

No Node? Use the first that exists: `bunx agent-wrapped@1.0.0 --json --no-open` · `deno run -A npm:agent-wrapped@1.0.0 --json --no-open` · or `git clone --depth 1 --branch v1.0.0 https://github.com/leonardodaviti/agent-wrapped "$TMPDIR/agent-wrapped" && node "$TMPDIR/agent-wrapped/src/cli.mjs" --json --no-open`. If none works, say so and point to https://leonardodaviti.github.io/agent-wrapped.

If a sandbox blocks reading a folder, ask the user once for read access; otherwise continue and mention which harness was skipped.

## 2 · Write the roast

Read ONLY the printed `wrapped-<year>.json` (never transcripts, prompts or other files). Write one roast line:
- at most 12 words, cites at least one real number copied exactly from the file's `awards[].value` / `totals` (re-read the file; never reuse numbers from memory or an older run);
- roast habits, never the person; never quote prompts, never name projects; nothing about health, money troubles or identity;
- funny, warm, a little savage. Example shape: "1,906 pleases, 13 wtfs. Your agent has seen both sides of you."

## 3 · Render and open

```bash
npx -y agent-wrapped@1.0.0 --from "<path to wrapped-<year>.json>" --roast "<your line>" --roast-by "<your harness, e.g. Claude Code>"
```

If `handle.github` in the file is null, ask the user for their GitHub username first and add `--handle <name>`. If they ask for a different look, add `--skin <wrapped|anthropic|claude-code|codex|opencode|pi|hermes|mistral-vibe|yours>` (default: their most-used harness and its own theme).

## 4 · Hand over

Tell the user, briefly: the story is open in their browser; tap through; the last slide saves images (Story 1080×1920, X 1200×1600, Reddit 1080×1350) and copies a caption, and its QR code opens the wrap on their phone for posting. Offer to re-roll the roast. If they use a harness the program didn't find, say it isn't supported yet.
