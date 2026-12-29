# Homebase

Claude Code in your browser, on any of your devices, privately over Tailscale.

- **File tree** for every project under your workspace roots, with a file viewer.
- **Chat with full Claude Code**: same tools, CLAUDE.md, settings, hooks, MCP servers, **skills**, **subagents** and **slash commands** as the CLI (built on the Claude Agent SDK, using your existing Claude Code login).
- **Parallel sessions** as tabs, each in its own folder, streaming at the same time.
- **Pin** a session (the pin beside it in the sidebar, or in its header): closing its tab leaves it running, and it stays in the sidebar on every device. If it stops, opening it continues the chat, or starts the terminal's program again.
- **Permission prompts** (Allow / Always allow / Deny), `AskUserQuestion` answers, plan approval, Stop button, per-session permission mode and model switch.
- **History**: resume any past Claude Code session for a project (including ones started in the terminal).
- Works on a phone (add it to the home screen).

## Run

```bash
npm install
cp .env.local.example .env.local   # edit roots / allowed users
npm start                           # http://localhost:4180
```

## Use it from anywhere (private)

```bash
scripts/service.sh install    # background service + `tailscale serve` on https port 8443
scripts/service.sh status     # prints https://<your-mac>.<tailnet>.ts.net:8443
scripts/service.sh restart    # after code changes
```

How it stays private: the server listens on 127.0.0.1 only. Requests from anywhere else are refused unless they arrive
through Tailscale Serve, which authenticates the person and adds a `Tailscale-User-Login` header. Set
`TAILSCALE_ALLOWED_USERS` to your login to allow only yourself. Never use `tailscale funnel`, which would make it public
(the server refuses those requests anyway). Mutating API calls also require a same-origin JSON request with a custom
header, so other sites can't drive it from your browser.

Anyone who can open the page can run commands on this Mac as you, the same as typing in your terminal, so keep the
allowlist to your own account.

## Config (`.env.local`)

| Key | Default | |
|---|---|---|
| `PORT` | `4180` | local port |
| `WORKSPACE_ROOTS` | `~/Documents/Code` | comma-separated folders whose subfolders are projects |
| `TAILSCALE_ALLOWED_USERS` | (any tailnet user) | comma-separated Tailscale logins allowed in |
