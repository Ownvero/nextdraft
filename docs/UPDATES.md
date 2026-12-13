# Install Nextdraft and receive stable updates

## First installation

1. Install [Git](https://git-scm.com/downloads) and [Node.js 24 LTS](https://nodejs.org/). Use a private user account and a folder where you have write access.
2. On the [official Releases page](https://github.com/Ownvero/nextdraft/releases/latest), download **install.mjs** and **SHA256SUMS** from a stable release of v1.1.0 or later. The v1.0.0 release predates this installer.
3. In a terminal opened in Downloads, compare the file hash with the `install.mjs` line in **SHA256SUMS**. Run `node install.mjs` if it matches.

| System | Check the hash | Start the studio |
| --- | --- | --- |
| Windows PowerShell | `Get-FileHash .\install.mjs -Algorithm SHA256` | Open the Nextdraft shortcut in Start. |
| macOS | `shasum -a 256 install.mjs` | Open Nextdraft in Applications if the native wrapper was built. |
| Linux | `sha256sum install.mjs` | Open Nextdraft from your applications menu. |

The installer creates a new **Nextdraft** folder in your home directory, downloads the latest stable version, checks the downloaded commit against the published tag, then runs setup. It stops if the destination exists. To use a different location, run `node install.mjs "path/to/new folder"`. Add `--no-shortcut` to skip creating shortcuts and the macOS wrapper. On any system you can run `npm run app` in the installed folder. Keep that folder in place.

The program uses the same source checkout across platforms. Native Windows users need WSL2 for autonomous video editing. See the [setup guide](GETTING_STARTED.md) for optional tools and connections.

## Get an update

Nextdraft checks the [latest stable GitHub release](https://github.com/Ownvero/nextdraft/releases/latest) on startup and every six hours while open. You can check manually under **Models → Software Updates**. GitHub receives the installed commit hash for comparison.

1. Read **What’s new** and review the changes. Save your work, finish active conversations, uploads and edits, and keep a private backup of your `data` folder.
2. Choose **Install Update**. Confirm the proposed version. Nextdraft checks the release again and accepts only a fast-forward to the exact reviewed commit. It stops for changed tracked files or conflicts with local files. It uses the dependency lockfile with install scripts disabled.
3. Quit Nextdraft completely and reopen it. On Windows, close the studio server window before relaunching the shortcut or running `npm run app` once. This lets Windows replace packages held open by the server. Developers using `npm run dev` should launch with `npm run app` once to complete a queued update.
4. Check **Models → Software Updates** again to confirm the installed version.

The updater changes the studio source. If release notes mention a new native macOS wrapper or shortcut, quit Nextdraft and rerun setup from the installed folder. A production deployment using `npm start` also needs a fresh `npm run build`.

If you prefer a terminal, quit the studio and run `./update.sh` from your Git installation in Bash, including Git Bash on Windows.

### Moving an older Windows Git installation to stable updates

When v1.1.0 is published, Windows users on an older version can avoid locked packages during their first upgrade by closing the studio completely and running `bash update.sh` from Git Bash in the installed folder. The old updater follows `main`. Review the incoming commit before approving. After the upgrade, use the shortcut or `npm run app` and check **Models → Software Updates**.

### Problems

- **Source archive**. A ZIP or tarball lacks Git history. Keep your original installation, back up the full folder and follow the [one-time migration guide](GETTING_STARTED.md#if-software-updates-wont-install). That guide replaces tracked files. Save any custom source changes separately first.
- **Local changes or diverged history**. Keep your edits and inspect `git status`. Ask whoever maintains your custom version to reconcile it with the release. The updater leaves these changes in place.
- **Newer than stable**. A development checkout may be ahead of the latest published release. Wait for the next stable version. Nextdraft never downgrades it.
- **Network issue**. Try again later. A queued Windows update retries at a future launch if GitHub is unavailable.
- **Interrupted update**. Quit the app and inspect `git status` and `git log -1`. Follow the [recovery instructions](../README.md#keeping-up-to-date). If a pending Windows update needs to be cancelled, with Nextdraft closed and no update running, remove only the file printed by `git rev-parse --git-path nextdraft-pending.json`. Check for updates again.

## Publish an update as the maintainer

1. Prepare an approved change on `main`. Make sure the version in `package.json` and `package-lock.json` matches a new, higher stable tag. For example, version `1.1.0` corresponds to `v1.1.0`. Use a fresh tag. Keep local data, credentials and build products out of Git.
2. In the official repository, open [Actions → Verify Nextdraft](https://github.com/Ownvero/nextdraft/actions/workflows/ci.yml). Select **Run workflow**, choose **main**, enter the new release tag and a short summary for users. Leave the tag empty for verification only.
3. Run the workflow. It verifies the commit on Windows, Linux and macOS. The release job runs only for an explicit dispatch with a tag after the verification matrix passes. It checks the version and current branch tip, then publishes the tested commit, standalone installer, source archive and checksums. The repository must allow that job to write releases and create tags.
4. Check the published assets and notes on the [Releases page](https://github.com/Ownvero/nextdraft/releases). Verify the update from a previous Git installation. Users see an offer on their next check and choose when to install.

Keep release and workflow permissions limited to trusted maintainers. Protect the main branch and release tags. Avoid moving a release tag. To fix a bad release, publish a higher version containing the correction. The app trusts the official GitHub repository and HTTPS. The checksums are distributed with the release and do not provide independent code signing.

Earlier versions checked every commit on `main`. Users of that updater must install the first version with stable updates to switch to this release process. Development continues on branches until changes are ready for those older installations too.
