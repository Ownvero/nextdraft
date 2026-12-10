# NextDraft final release report

## Native macOS verification — 10 December 2026

**NO-GO for stable and binary release.** The published [v1.0.0-rc.1 source prerelease](https://github.com/Ownvero/nextdraft/releases/tag/v1.0.0-rc.1) remains the current release.

The tested source was the GitHub release tarball for `0ddc9cbb46d8738cde0cf8d03de5b50a9c89c58c`. SHA-256 was `5c5bb38a7dd39902ceab7460a74ea78d5c939bc03f1278b896a070aa6da4573d`, matching the published checksum. Remote `main` at `e3d72b76951cfbe51df1f759765a3e438109d672` differed only in this report and its prerelease checksum file. No NextDraft product code changed during this run.

Both runs used an isolated arm64 workspace on macOS 27.2.1 (26B131), Xcode 27.2 (27B52), Apple Swift 6.4.2, standalone Command Line Tools package 26.3, Node.js 24.21.0, npm 11.19.0, FFmpeg and FFprobe 9.0.1, whisper.cpp 1.9.5 with local GGML models present, Claude Code 2.1.332, and Codex CLI 0.172.0. No verified live provider calls, paid GPU rentals, GitHub Actions, or production project changes occurred. No valid code-signing identity was available.

| Gate | Native result |
|---|---|
| Clean dependencies, type checking and production build | `npm ci --offline --ignore-scripts --no-audit --no-fund` installed 137 packages from the lockfile using the existing npm content cache. `npm run typecheck` and `NEXT_TELEMETRY_DISABLED=1 npm run build` passed. |
| Test suite | `BOE_INTEROP_OUT=… npm test` passed 72 tests across 12 files, including update and rollback fixtures, render integrity, failed revision preservation, provider configuration and cancellation mocks, and the interchange fixture. The media-share suite failed during setup, so its six cases did not execute. Standalone Node and the production server both got `listen EPERM` on a fresh loopback port in the managed session. |
| Native build and packaging | `bash scripts/build-mac-app.sh <isolated-app>` compiled the Cocoa/WebKit wrapper and produced the app bundle after redirecting Swift's module cache into the workspace. Plist validation passed with application ID `com.nextdraft.app`, minimum macOS 13.0, source version `1.0.0-rc.1` and bundle build `1.0.0fc1`. |
| Launch, identity and session | Direct launch with an isolated profile exited with SIGABRT before UI evidence could be collected. The session denied loopback server startup. Cocoa/WebKit behavior, identity challenge before token transfer, automatic sign-in, production startup-log permissions, native shutdown and cleanup, and restart/persistence remain open. The running production installation was left alone. |
| Video and AI | Local FFmpeg render and integrity regressions passed on synthetic media. Worker tests use test doubles. Live Claude and Codex editing and revision recovery on this Mac remain open. This managed session also refused nested `sandbox-exec`. No sandbox controls were changed. |
| Interoperability | The exported fixture passed Bang On Pro's native Swift decoder test with linked media, video/audio placement, timed graphics, transcript cache, missing-media cases and original-file checks. Native discovery, GUI handoff, playback, editing and movie export remain open. |
| Security and licensing | Gitleaks 8.30.1 found no secrets in the exact release archive. Existing MIT terms, notices and the CycloneDX 1.5 SBOM with 55 runtime entries were present. A fresh npm audit was attempted and failed to reach the registry. Earlier Linux audit evidence is retained below. |

GitHub access through the connected account permitted commit and branch inspection. Local Git/CLI could not resolve GitHub, and the authenticated connector did not expose repository administration endpoints. Prior HTTP 403 administration results are recorded below. An Ownvero repository administrator must enable private vulnerability reporting, configure branch protection against force-pushes and deletions without mandatory unavailable CI, and update the description and topics if needed. The public prerelease and its archives were preserved. No stable tag, new release assets, signing or notarisation were performed.

Repeat the open gates in an interactive, isolated Mac profile with functional loopback, WebKit and permitted provider sandboxes. Verify both applications together before creating a stable tag. Source release remains independent of Apple signing. Any consumer binary requires authorised Developer ID signing and notarisation.

## Release decision

| Item | Result |
|---|---|
| Version | `v1.0.0-rc.1`, public source prerelease |
| Tagged commit | `0ddc9cbb46d8738cde0cf8d03de5b50a9c89c58c` |
| Initial `main` | `d245a003fbc3be495286c3b52bb54e928277b997` |
| Hardening branch | `f2ce4725eb2c5ff5ccb7ddbd1621aeebb6658b04` was already an ancestor of `main`. The three subsequent commits were retained and reviewed. |
| GitHub release | [NextDraft 1.0.0-rc.1](https://github.com/Ownvero/nextdraft/releases/tag/v1.0.0-rc.1) |
| Gates | GO for the Linux-verified source prerelease. Stable and macOS binary release gates remain open. |

The tagged commit is the exact source archive snapshot. This evidence report was committed after confirming the public release and its archive checksums.

## Findings and resolutions

| Finding | Resolution and evidence |
|---|---|
| ND-R01 Render integrity | Both render paths require video stream metadata, positive duration, and a successful full FFmpeg decode. Tests use real valid, truncated, corrupt, and audio-only media. |
| ND-R02 Stale renders | Cutter assigns a private workspace to each attempt. Render media, project files, and manifests are published together after verification. A failed revision leaves the previous successful version available. Restart recovery checks the correct attempt. |
| ND-R03 Project routing | Revisions require the selected project's matching job. Informational prompts stay in chat. Explicit selection and Director-to-Cutter handoffs have routing coverage. Interchange files are scoped to the selected job and source assets. |
| ND-R04 Credential protection | Proactive settings, provider errors, agent responses, and video diagnostics redact secrets. Raw resume identifiers are absent from API output, and sign-in query values are absent from captured startup logs. Media and generated export metadata use ownership, file type, and canonical containment checks. |
| ND-R05 Database integrity | Single-server writes update the latest snapshot through serialized mutations. Concurrent settings/background work no longer saves stale whole-state snapshots. Existing atomic writes, backup recovery, and legacy migration are preserved. |
| ND-R06 AI execution safety | Codex and Claude workers use bounded filesystem access and a limited environment. The worker process group receives timeout and cancellation signals. Codex passed an offline Linux workspace test. Claude refused to start unsandboxed when `socat` was unavailable. Antigravity runs in its documented default review mode with the shell sandbox enabled. Its CLI was unavailable for execution here. |
| ND-R07 Install and update | Clean locked install, exact reviewed fast-forward, rollback and retry, and safe refusal from a source archive were verified in isolated Linux fixtures. The macOS wrapper uses the package version, protects startup logs, and challenges the local server before handing it the session token. Server-side proof was checked over HTTP. Cocoa and WebKit build and launch are still pending. |

The initial hardening report is retained as historical evidence. Its local-session, redaction, share tunnel, media path, worker, OAuth, updater, and recovery controls remain incorporated. ND-17 and ND-18 were addressed by this work. ND-16 retains owner-only credential storage in local files. ND-19 retains scoped provider controls and restrictions on untrusted tool use. ND-20 remains complete with Postiz removed. [Historical hardening report](../release-hardening/RELEASE_REPORT.md)

## Verification run for this candidate

Environment was Linux x86-64, Node.js `24.22.3`, npm `11.19.1`, and FFmpeg `7.1.5`. The following results were obtained during this release work.

| Check | Result |
|---|---|
| `npm ci --ignore-scripts --no-audit --no-fund` | Passed, 136 packages installed from the lockfile. |
| `npm run typecheck`, `npm test` | Passed. 78 Vitest tests in 13 files. No standalone ESLint configuration exists. |
| `NEXT_TELEMETRY_DISABLED=1 npm run build` | Passed. Next.js compiled and generated its production pages. |
| Production HTTP smoke on a loopback port | Passed. Unauthenticated state returned 401, the wrapper proof matched, sign-in cookies carried HttpOnly and SameSite=Strict, the studio opened empty, and neither API output nor the startup log included the session token. |
| Worker controls and render integrity | Offline sandbox and regression checks passed for scoped Codex, Claude fail-closed behavior, CLI cancellation and timeout, revision preservation, and video probing and decoding. Authenticated provider requests were outside this local run. |
| Shell syntax, workflow lint, `git diff --check` | Passed. The Actions workflow is committed for future runs. No Actions outcome was used for the release. |
| Source package install | Passed from the exact tarball. Setup created five generic Brand Brain templates and no private project, database, env file, or session token. Linux refused native wrapper packaging before creating a bundle. |
| CLI update fixture | Passed review/cancel, rollback after actual install failure, and successful fast-forward retry with ignored user data preserved. |
| Interoperability | The existing `BOE_INTEROP_OUT` Vitest fixture passed. Bang On Pro's existing `NextdraftInteropTests` passed when compiled with the repository's decoder and project model sources in a Foundation-only Linux harness. The same fixture covered v2 multitrack structure, source media and cache references, timed graphics and audio, absent required and optional media, preservation of originals, and repeat export. The native application discovery and launch remain pending on macOS. |

## Security and licensing

- `npm audit --audit-level=high` and `npm audit --omit=dev --audit-level=high` both reported zero vulnerabilities. Gitleaks 8.30.1 found no matches in the release tree. The complete reachable Git history contained one synthetic test fixture, confirmed at `0c57740` in `tests/security/redact.test.ts`, and no verified credentials.
- MIT attribution to Liban Ali was preserved from the repository licence and rename history. The CycloneDX 1.5 production SBOM contains 55 locked runtime components, including platform variants. Its schema and package licence declarations were checked. Separate CLI terms and third-party materials are described in the notices. [Licence](../../LICENSE) · [Notices](../../THIRD_PARTY_NOTICES.md) · [SBOM](../../sbom.cdx.json)
- Private vulnerability reporting, branch protection, and repository metadata updates were attempted. GitHub returned HTTP 403 for these administration operations. Public visibility and Git history were preserved.

## Owner-confirmed acceptance

The owner confirmed existing automated tests, a clean Mac installation, real multicamera production editing, genuine AI-driven video editing, AI-driven revisions, and core product acceptance. These are owner statements supplied for this release. The automated results above are the independently executed checks. The changed native wrapper still needs a targeted Mac check.

## Assets, limitations, and owner actions

GitHub's archive upload endpoint returned HTTP 401 for custom assets. The public release uses GitHub-generated tar and ZIP downloads. The tarball matched the locally reproduced `git archive | gzip -n` byte for byte, and all 137 files matched across the ZIP and tarball. SHA-256 checksums are recorded in the release notes and the checksum file. No macOS app bundle was distributed. [Release assets](https://github.com/Ownvero/nextdraft/releases/tag/v1.0.0-rc.1) · [SHA256SUMS](v1.0.0-rc.1.SHA256SUMS)

Before a stable tag, run a targeted Mac build and launch from the tagged source, check local server verification and sign-in, and complete the native Bang On Pro handoff. Any prebuilt consumer app requires authorised Developer ID signing and notarisation. A repository administrator can enable private vulnerability reporting and branch protection without required unavailable checks. Revoke any legacy personal Postiz API key that was created for NextDraft. [Install, upgrade, uninstall, and troubleshooting](../../README.md)

## Files changed

```text
M	.github/ISSUE_TEMPLATE/bug_report.yml
A	.github/workflows/ci.yml
M	.nvmrc
A	CHANGELOG.md
M	CONTRIBUTING.md
M	README.md
M	SECURITY.md
M	THIRD_PARTY_NOTICES.md
M	docs/CONNECT_SOCIALS.md
M	next.config.ts
M	package-lock.json
M	package.json
M	sbom.cdx.json
M	scripts/NextdraftApp.swift
M	scripts/build-mac-app.sh
M	setup.sh
M	src/app/api/cards/route.ts
M	src/app/api/chat/route.ts
M	src/app/api/media/stream/route.ts
M	src/app/api/plugins/tiktok/callback/route.ts
M	src/app/api/plugins/tiktok/route.ts
M	src/app/api/proactive/route.ts
M	src/app/api/publish/route.ts
M	src/app/api/state/route.ts
M	src/app/api/update/route.ts
M	src/app/api/video-jobs/route.ts
M	src/app/api/video/export-project/route.ts
M	src/app/api/video/render/route.ts
M	src/components/CreatorDashboard.tsx
M	src/components/VideoJobCard.tsx
M	src/components/VideoStudioTab.tsx
M	src/lib/agents.ts
M	src/lib/chat-routing.ts
A	src/lib/cli-process-group.ts
M	src/lib/instagram.ts
M	src/lib/llm.ts
M	src/lib/proactive-watcher.ts
M	src/lib/project-export.ts
M	src/lib/redact.ts
A	src/lib/render-integrity.ts
M	src/lib/safe-paths.ts
A	src/lib/server-redact.ts
M	src/lib/session.ts
M	src/lib/store.ts
M	src/lib/tiktok.ts
M	src/lib/twitter.ts
M	src/lib/types.ts
M	src/lib/video-engine.ts
M	src/lib/video-jobs.ts
M	src/lib/youtube.ts
M	src/middleware.ts
M	tests/interop/bangon-export.test.ts
M	tests/interop/chat-video-routing.test.ts
A	tests/interop/local-render.test.ts
A	tests/interop/render-integrity.test.ts
M	tests/interop/video-worker.test.ts
A	tests/security/media-stream.test.ts
A	tests/security/provider-redact.test.ts
M	tests/security/redact.test.ts
M	tests/security/session.test.ts
M	tests/security/store.test.ts
A	tests/security/update.test.ts
M	update.sh
A	docs/release/FINAL_RELEASE_REPORT.md
A	docs/release/v1.0.0-rc.1.SHA256SUMS
```
