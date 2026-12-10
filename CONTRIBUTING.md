# Contributing to Nextdraft

Thanks for helping. Nextdraft is MIT licensed; by contributing you agree your contribution is
released under the same licence.

## Before you start

- Open an issue to discuss larger changes first.
- Security problems: follow [SECURITY.md](SECURITY.md), not a public issue.

## Development

```bash
npm ci && npm run typecheck && npm test && npx next build
```

All checks must pass before a pull request is reviewed.

## Pull requests

- Keep each pull request focused on one change and describe how you tested it.
- Add or update tests for behaviour changes, especially anything touching files, credentials,
  external processes or network access.
- Never commit secrets, personal data, `data/` contents, media files or build output.
- Do not add permission-bypass flags (for example `--dangerously-skip-permissions`) to AI CLI calls.
