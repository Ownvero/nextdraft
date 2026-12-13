# Getting Started with Nextdraft

For **Windows, Linux and macOS**, start with the [stable installer and update guide](UPDATES.md) once v1.1.0 is available. Return here for studio setup and account connections. The manual Git commands below install the development branch.

A plain-language guide for Mac and Windows. Allow about 20 minutes for setup, plus about 15 minutes each for Instagram and TikTok if you want them.

You'll copy and paste a few short commands. You don't need to understand them; just paste each one and press **Enter**.

---

## Part 1: Install Nextdraft

### Step 1: Install Node.js and Git (one time)

1. Go to **https://nodejs.org**, download the version marked **LTS** and run the installer, clicking **Next/Continue** through the steps.
2. **Windows only:** do the same with Git from **https://git-scm.com/download/win**. The default options are fine. (On a Mac, Step 2 offers to install it for you.)

### Step 2: Download and set up Nextdraft

Git keeps your copy linked to GitHub, so you can update from inside the app. Don't use GitHub's **Download ZIP** button: in-app updates don't work with it.

**On Mac**

1. Open **Terminal** (press `Cmd + Space`, type *Terminal*, press Enter).
2. Paste this and press Enter:

   ```
   cd ~ && git clone https://github.com/Ownvero/nextdraft.git && cd nextdraft && bash setup.sh
   ```

3. If a box pops up asking to install "command line developer tools", click **Install**, let it finish, then paste the same command again.
4. Wait until it says **Setup complete**.

**On Windows**

1. Open **Command Prompt** (Start menu → type *cmd*, press Enter). If it was already open when you installed Node.js or Git, close it and open a new one.
2. Paste this and press Enter:

   ```
   cd /d "%USERPROFILE%" && git clone https://github.com/Ownvero/nextdraft.git && cd nextdraft && setup.cmd
   ```

3. Wait until it says **Setup complete**, then press any key.

Nextdraft is now in a folder called `nextdraft` inside your user folder. Keep it there: the app runs from it, and it holds your projects.

### Step 3: Open Nextdraft

- **Mac:** open **Nextdraft** from your Applications folder (or press `Cmd + Space` and type *Nextdraft*).
- **Windows:** double-click the **Nextdraft** shortcut on your Desktop. A black window opens first, then the studio opens in your browser. **Leave the black window open while you use Nextdraft.** Closing it closes the studio.

The **Studio Setup Guide** opens the first time. It walks you through your name, your brand and your AI engine (Part 2).

---

## Part 2: Connect an AI engine (required)

Nextdraft's agents use the AI subscription you already pay for. You need **at least one** of these.

### Option A: Claude (Claude Pro or Max plan)

**Mac:** in Terminal, paste:

```
curl -fsSL https://claude.ai/install.sh | bash
```

**Windows:** open **PowerShell** (Start menu → type *PowerShell*) and paste:

```
irm https://claude.ai/install.ps1 | iex
```

Then close that window, open a new one, type `claude` and press Enter. Follow the steps to sign in with your Claude account. When it's done, type `/exit`.

### Option B: ChatGPT (ChatGPT Plus or Pro plan)

**Mac** (Terminal) or **Windows** (**Command Prompt**: Start menu → type *cmd*), paste:

```
npm install -g @openai/codex
```

Then type `codex login` and sign in with your ChatGPT account in the browser window that opens.

> **Mac:** if you see "permission denied" or "EACCES", run `sudo npm install -g @openai/codex` instead and type your Mac password (nothing shows as you type; that's normal).

### Finish in Nextdraft

Go back to Nextdraft and click **Recheck CLIs** in the setup guide (or reopen the app). Your engine should show as connected. Pick it and finish the guide.

---

## Part 3: Connect your socials (optional)

All of these are in Nextdraft under **Plugins**.

### YouTube (1 minute)

Enter your handle (like `@yourname`) and click **Save YouTube Plugin**. Done.

### Gmail brand-deal watcher (3 minutes)

1. Turn on **2-Step Verification** for your Google account: https://myaccount.google.com/signinoptions/two-step-verification
2. Create an **App Password**: https://myaccount.google.com/apppasswords. Name it *Nextdraft* and copy the 16-letter code.
3. In **Plugins → Gmail**, enter your email and that 16-letter code (**not** your normal Google password), turn on **Auto-Watch**, and click **Connect & Save Gmail**.

### Instagram (about 15 minutes)

You need an Instagram **Creator** or **Business** account that's linked to a Facebook Page. (In Instagram: Settings → Account type and tools.)

1. Go to **https://developers.facebook.com** and log in with Facebook.
2. Click **Create App**, choose the **Business** type, and give it any name (like *My Nextdraft*).
3. In your new app, find **Instagram** in the product list and click **Set up**.
4. Go to **App Roles → Roles**, add your Instagram account as an **Instagram Tester**.
5. Open **instagram.com** in your browser, go to **Settings → Apps and websites → Tester invites** (on some accounts it's under *Website permissions*), and **accept** the invite.
6. Back on the Facebook developer site, open **Instagram → API setup** and click **Generate token** next to your account. Copy the long token (it starts with `IGAA` or `EAA`).
7. On the same page, copy your **Instagram Account ID** (the number shown under your username).
8. In Nextdraft, open **Plugins → Instagram**, paste your handle, the Account ID and the token, and click **Save & Sync Instagram**.

Your follower count and recent posts should appear on the Dashboard.

### TikTok (about 15 minutes)

1. Go to **https://developers.tiktok.com** and log in with your TikTok account.
2. Click **Manage apps → Connect an app** (or **Create app**) and give it any name.
3. At the top of your app page, switch to the **Sandbox** tab (not Production).
4. Click **Add products** and add both **Login Kit** and **Content Posting API**. Then set:
   - **Redirect URI:** paste `http://localhost:3000/api/plugins/tiktok/callback`
   - **Scopes:** tick all four: `user.info.basic`, `user.info.stats`, `video.list` and `video.upload` (Nextdraft asks for all of them, so connecting can fail if one is missing)
5. Under **Target Users**, add your own TikTok account. Stay logged in to that same account in your browser.
6. Copy the **Client Key** (starts with `sbaw`) and the **Client Secret** from the Sandbox tab.
7. In Nextdraft, open **Plugins → TikTok**, paste both, and click **Save & Connect TikTok**. Approve the TikTok screen that opens.

**Want to post a video file straight to Instagram Reels?** Install one small helper:
- **Mac:** in Terminal, `brew install cloudflared` (needs Homebrew from https://brew.sh)
- **Windows:** in Command Prompt, `winget install Cloudflare.cloudflared`

---

## Showing files to Director

In a project's chat, click **+ File**, drag files in, or paste a screenshot. Director can read images (PNG, JPG, WebP), PDFs, Word files (.docx), and TXT, MD or CSV files, up to 25 MB each.

- **Files are sent to the AI you chose**, so think before attaching private contracts.
- **Images** only work with the Claude, ChatGPT or Antigravity sign-ins, not with API keys or local models.
- **Scanned PDFs** have no text to read. Attach screenshots of the pages instead.
- To **use an image in a video edit**, attach it with **+ Video** instead.

---

### Publishing from the studio

Connect [YouTube](youtube-publishing.md) or [X](X_PUBLISHING.md) from **Publish**. A connection in Plugins retrieves analytics separately. The content plan saves dates locally. Use the destination's review and confirmation controls to upload immediately.

## Part 4: Keep Nextdraft up to date

1. In Nextdraft, go to **Models → Software Updates** and click **Install Update** if there is one.
2. Quit Nextdraft and open it again. On Windows close the server window and use the shortcut or `npm run app`. See [first-time Windows migration](UPDATES.md#moving-an-older-windows-git-installation-to-stable-updates) for older installations.

Updates change the app, not your projects, connections, or agent and skill edits.

### If Software Updates won't install

This one-time fix is for you if **Software Updates** says either of these:

- **Automatic updates are unavailable:** you installed from a ZIP.
- **You have local edits:** you edited an agent or skill in an older version.

It works in your existing folder and keeps your projects, connections, and agent and skill edits. (If you've changed Nextdraft's code yourself, don't use it: it replaces code changes.)

1. **Quit Nextdraft** (on Windows, close its black window too).
2. Windows only: make sure Git is installed (Part 1, Step 1).
3. Paste the command for your computer. It expects Nextdraft in `nextdraft-main` in your Documents, where the ZIP goes. **If you installed with Git**, change the first part to `cd ~/nextdraft` (Mac) or `cd /d "%USERPROFILE%\nextdraft"` (Windows).

   **Mac** (Terminal):

   ```
   cd ~/Documents/nextdraft-main && cp -Rp data ../nextdraft-data-backup && git init -q && git fetch https://github.com/Ownvero/nextdraft.git main && git checkout FETCH_HEAD -- scripts/keep-edits.mjs && node scripts/keep-edits.mjs && git reset --hard FETCH_HEAD && bash setup.sh
   ```

   **Windows** (Command Prompt):

   ```
   cd /d "%USERPROFILE%\Documents\nextdraft-main" && xcopy data ..\nextdraft-data-backup /E /I /H /Q /Y && git init -q && git fetch https://github.com/Ownvero/nextdraft.git main && git checkout FETCH_HEAD -- scripts/keep-edits.mjs && node scripts/keep-edits.mjs && git reset --hard FETCH_HEAD && setup.cmd
   ```

4. Open Nextdraft and check your projects are there.

This first copies your data to a folder called `nextdraft-data-backup` next to Nextdraft's. That copy contains your saved logins, so keep it private and delete it once you're happy.

---

## If something isn't working

| Problem | Fix |
|---|---|
| "node is not recognized" / "command not found: node" | Node.js isn't installed, or you need to close and reopen the window after installing it. |
| "git is not recognized" | Git isn't installed (Windows: Part 1, Step 1), or you need to close and reopen the window after installing it. |
| "destination path 'nextdraft' already exists" | It's already downloaded. Run setup on its own: Mac `cd ~/nextdraft && bash setup.sh`, Windows `cd /d "%USERPROFILE%\nextdraft" && setup.cmd`. |
| Setup stops with an npm error | Check your internet connection, then run setup on its own (commands in the row above). |
| Windows: "running scripts is disabled on this system" | Use **Command Prompt** (cmd) instead of PowerShell for `npm` commands. |
| The setup guide says no AI engine is found | Make sure you finished signing in (Part 2), then close and reopen Nextdraft. |
| "Port 3000 is used by another program" | Another copy of Nextdraft (or another app) is running. Close it and try again. |
| "Sign-in required" in the browser | Close the browser tab and open Nextdraft again from the app or Desktop shortcut. |
| Instagram says the token is invalid | Tokens can expire. Generate a new one (Instagram step 6) and paste it again. |
| TikTok won't connect | Check all four scopes are ticked, you used the **Sandbox** key and secret, the Redirect URI is exactly as written above, and you're logged in to the TikTok account you added under Target Users. |
| Cutter (autonomous editing) says it isn't available on Windows | Expected for now: Cutter needs the AI's safety sandbox, which Windows doesn't have. Everything else works. Advanced users can run Nextdraft inside WSL2 to use Cutter. |

**Keep your logins private.** Never share screenshots of tokens, keys, or App Passwords. If you think one leaked, delete it where you created it and make a new one.
