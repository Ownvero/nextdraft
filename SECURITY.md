# Security policy

## Reporting a vulnerability

Please report security issues privately through GitHub:
**Security → Report a vulnerability** on https://github.com/Ownvero/nextdraft
(private vulnerability reporting). Do not open a public issue for security problems.

Include the version or commit, relevant diagnostics with secrets removed and the impact you observed. Coordinate disclosure with the maintainers through the private report.

## Supported versions

Only the latest release on the `main` branch receives security fixes.

## Scope

- The local studio server (`npm run dev` / `npm start`, Nextdraft.app) and its API routes
- Session sign-in, credential storage and redaction, file-path handling
- The Instagram Reels share server and tunnel, the updater, agent and CLI invocation

## Security model

Nextdraft is a single-user app with a loopback server on `127.0.0.1`. Studio pages and APIs use a local session token in `data/.session-token`, with owner-only file permissions. TikTok OAuth uses one-time state for its callback, and the wrapper's startup probe returns a signature for a fresh challenge. API credentials live in `data/db.json` and owner-only recovery backups. State and settings APIs return masked key values and omit stored OAuth tokens.

The optional Instagram Reels share server serves one selected video for at most 30 minutes. Selected AI and social integrations send requests and any necessary content to those services. Keep local database files, backups and startup logs private.

## Handling secrets

Never paste API keys, OAuth tokens, app passwords or session tokens into issues, logs or
screenshots. If a secret is exposed, revoke it with the provider and create a new one.
