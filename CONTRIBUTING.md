# Contributing to Nextdraft

Thanks for helping. Nextdraft is MIT licensed; by contributing you agree your contribution is
released under the same licence.

## Before you start

- Open an issue to discuss larger changes first.
- Security problems: follow [SECURITY.md](SECURITY.md), not a public issue.

## Development

Use Node.js 24 LTS and install FFmpeg, including FFprobe, for the interop and media tests.

```bash
npm ci --ignore-scripts
npm run typecheck
npm test
npm run build
npm audit --audit-level=high
bash -n setup.sh && bash -n update.sh && bash -n scripts/build-mac-app.sh
```

Include local results in the pull request, with any checks you could not run. Test wrapper changes on macOS with the Xcode Command Line Tools.

## Pull requests

- Keep each pull request focused on one change and describe how you tested it.
- Add or update tests for behaviour changes, especially anything touching files, credentials,
  external processes or network access.
- Keep credentials, local workspace data, original media and build outputs out of Git. Generic templates and synthetic test fixtures can be committed.
- Do not add permission-bypass flags (for example `--dangerously-skip-permissions`) to AI CLI calls.
