# Getting Started with Nextdraft

A plain-language guide for Mac and Windows. Allow about 20 minutes for setup, plus about 15 minutes each for Instagram and TikTok if you want them.

You'll copy and paste a few short commands. You don't need to understand them; just paste each one and press **Enter**.

---

## Part 1: Install Nextdraft

### Step 1: Install Node.js (one time)

1. Go to **https://nodejs.org**.
2. Download the version marked **LTS** and run the installer, clicking **Next/Continue** through the steps.

### Step 2: Download Nextdraft

1. Go to **https://github.com/Ownvero/nextdraft**.
2. Click the green **Code** button, then **Download ZIP**.
3. Unzip it **into your Documents folder**. You'll get a folder called `nextdraft-main`.

> **Windows:** keep it in Documents (inside your user folder), not straight on `C:\`. Your saved logins are only private to you inside your user folder.

### Step 3: Run setup

**On Mac**

1. Open **Terminal** (press `Cmd + Space`, type *Terminal*, press Enter).
2. Paste this and press Enter:

   ```
   cd ~/Documents/nextdraft-main && bash setup.sh
   ```

3. Wait until it says **Setup complete**. If a box pops up asking to install "command line developer tools", click **Install**, let it finish, then run the command above again. That's what builds the Nextdraft app.

**On Windows**

1. Open your `Documents\nextdraft-main` folder.
2. Double-click **setup.cmd**. If Windows shows a security warning about a downloaded file, click **Run** (or **More info → Run anyway**).
3. Wait until it says **Setup complete**, then press any key to close the window.

### Step 4: Open Nextdraft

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

## If something isn't working

| Problem | Fix |
|---|---|
| "node is not recognized" / "command not found: node" | Node.js isn't installed, or you need to close and reopen the window after installing it. |
| Setup stops with an npm error | Check your internet connection and run setup again. |
| Windows: "running scripts is disabled on this system" | Use **Command Prompt** (cmd) instead of PowerShell for `npm` commands. |
| The setup guide says no AI engine is found | Make sure you finished signing in (Part 2), then close and reopen Nextdraft. |
| "Port 3000 is used by another program" | Another copy of Nextdraft (or another app) is running. Close it and try again. |
| "Sign-in required" in the browser | Close the browser tab and open Nextdraft again from the app or Desktop shortcut. |
| Instagram says the token is invalid | Tokens can expire. Generate a new one (Instagram step 6) and paste it again. |
| TikTok won't connect | Check all four scopes are ticked, you used the **Sandbox** key and secret, the Redirect URI is exactly as written above, and you're logged in to the TikTok account you added under Target Users. |
| Cutter (autonomous editing) says it isn't available on Windows | Expected for now: Cutter needs the AI's safety sandbox, which Windows doesn't have. Everything else works. Advanced users can run Nextdraft inside WSL2 to use Cutter. |

**Keep your logins private.** Never share screenshots of tokens, keys, or App Passwords. If you think one leaked, delete it where you created it and make a new one.
