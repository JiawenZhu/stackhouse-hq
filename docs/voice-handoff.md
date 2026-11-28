# Handing work from a voice chat to a coding CLI

Talk to an agent in StackHouse HQ, and when you say go ("fix it", "ask Codex to…", the **Hand off** button) it
passes the work to a real coding CLI on the computer the office runs on, shows what that CLI is doing, and reads its
result back to you in the chat.

| CLI | Command it runs | Follow-ups |
| --- | --- | --- |
| Claude Code | `claude -p … --output-format stream-json --permission-mode acceptEdits --allowedTools …` | `--resume <session>` |
| Codex | `codex exec --json -o <file> -s workspace-write --approve-for-me …` | `codex exec resume <thread> …` |
| Antigravity | `agy -p … --output-format stream-json --mode accept-edits` | `--conversation <id>` |

- **Which CLI:** the one you name ("have Antigravity do it"), else the one picked under **Settings → Hand work to**,
  else the agent's own.
- **Where:** in the repo's local checkout when the office knows it, else in the office's own clone of the repo.
- **What it may do:** edit files, plus read-only git and the repo's own `npm test` / `npm run` scripts for Claude
  Code; Codex works in its workspace-write sandbox with automatic approval review; Antigravity accepts edits. Set
  `STACKHOUSE_CLAUDE_PERMISSION_MODE` (for example `auto`) to give Claude Code a different permission mode.
- **Follow-ups** to the same CLI continue its session. One asked while a run is going waits for it to finish.
- **The result** (the CLI's own two-or-three-sentence summary and any pull request link) is spoken in the chat and
  written to the repo's `CONVERSATION_NOTES.md` under "Hand-off results", so the next session knows what happened.
- **No CLI installed:** the request is saved under "Waiting for the next coding session" in
  `CONVERSATION_NOTES.md` instead, and the chat says so.

The demo and the public site (which runs the demo on Cloud Run) only simulate hand-offs: no CLI runs there, and
the card in the chat is marked **demo**. Real hand-offs run only from an office on your own machine. Never expose
such an office to the internet without sign-in: anyone who can talk to it can start a coding CLI in your repos.
