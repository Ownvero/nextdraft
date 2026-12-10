# Security policy

## Reporting a vulnerability

Please report security issues privately through GitHub:
**Security → Report a vulnerability** on https://github.com/Ownvero/nextdraft
(private vulnerability reporting). Do not open a public issue for security problems.

Include the version or commit, steps to reproduce, and the impact you observed. We aim to
acknowledge reports within 5 working days and to agree a disclosure date with you.

## Supported versions

Only the latest release on the `main` branch receives security fixes.

## Scope

- The local studio server (`npm run dev` / `npm start`, Nextdraft.app) and its API routes
- Session sign-in, credential storage and redaction, file-path handling
- The Instagram Reels share server and tunnel, the updater, agent and CLI invocation

## Security model

Nextdraft is a single-user app that runs on your own Mac. The server binds to 127.0.0.1 and
every page and API requires a local session token (`data/.session-token`, owner-only). API keys
live in `data/db.json` (owner-only permissions) and are never returned by the API; the UI only
sees masked values. Public exposure happens only through the Instagram Reels share server, which
serves one approved video file for at most 30 minutes.

## Handling secrets

Never paste API keys, OAuth tokens, app passwords or session tokens into issues, logs or
screenshots. If a secret is exposed, revoke it with the provider and create a new one.
