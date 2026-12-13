# Connecting Social Accounts & Plugins

Credentials entered in Plugins are stored in `data/db.json` and its local recovery backups. Enabled plugins send credentials and request data to their respective providers as needed. Every plugin is optional. Provider plans, developer permissions and publishing approvals vary by account.

---

## Direct uploads from Publish

[Connect YouTube for uploads](youtube-publishing.md) or [connect X for video posts](X_PUBLISHING.md). Each integration requires its own sign-in. Publishing tokens are stored locally in `data/publishing/` and stay out of the shared Creator Brain and database. Keep this directory private.

## 1. YouTube analytics (no API key required)

1. Open **Plugins -> YouTube**.
2. Enter your YouTube handle (for example `@yourhandle`) or full channel URL.
3. Click **Save YouTube Plugin**.

Your live subscriber count and video count sync automatically on the Dashboard.

---

## 2. Gmail (Brand Deal Watcher)

1. Enable **2-Step Verification** on your Google account first ([turn it on here](https://myaccount.google.com/signinoptions/two-step-verification)). If 2-Step Verification is off, Google's App Passwords link will show *"The setting you are looking for is not available for your account."*
2. Go to [myaccount.google.com/apppasswords](https://myaccount.google.com/apppasswords) and generate a 16-character App Password.
3. Open **Plugins -> Gmail**, enter your email and the 16-character App Password (not your regular Google password), toggle **Auto-Watch**, and click **Connect & Save Gmail**.

---

## 3. Instagram (Meta Graph API)

Requires an Instagram **Creator** or **Business** account linked to a Facebook Page.

1. Go to [developers.facebook.com](https://developers.facebook.com) and create a **Business** app with the **Instagram** product added.
2. Under **App Roles -> Roles**, add your Instagram account as an Instagram Tester and accept the invite inside Instagram Settings.
3. In **Instagram -> API setup**, generate an access token (`IGAA...` or Meta System User `EAA...`) and note your **Instagram Account ID** (shown under your username).
4. Open **Plugins -> Instagram**, paste your handle, Account ID, and token, then click **Save & Sync Instagram**.

---

## 4. TikTok (Login Kit Sandbox)

TikTok requires a developer Sandbox app for personal local dashboards.

1. Go to [developers.tiktok.com](https://developers.tiktok.com) and create an app.
2. Switch to the **Sandbox** tab (not Production).
3. Add the **Login Kit** product with:
   - Redirect URI: `http://localhost:3000/api/plugins/tiktok/callback`
   - Scopes: `user.info.basic`, `user.info.stats`, `video.list`
4. Under **Target Users**, add your TikTok account and make sure you are logged into that exact account in your browser.
5. Copy the **Sandbox Client Key** (`sbaw...`) and **Sandbox Client Secret** (note: Sandbox and Production have different secrets).
6. Open **Plugins -> TikTok**, paste both values, and click **Save & Connect TikTok**.

---

## 5. X (Twitter)

1. Open **Plugins -> X (Twitter)** and enter your X handle (`@yourhandle`).
2. *(Optional)* Paste an **X API v2 Bearer Token** from [developer.x.com](https://developer.x.com) to sync live follower counts and recent posts on your Dashboard.
3. Click **Save X Plugin**.

---

## 6. Telegram Alerts (Optional)

1. Message `@BotFather` on Telegram and run `/newbot` to get your Bot Token.
2. Message your new bot once, then visit `https://api.telegram.org/bot<YOUR_TOKEN>/getUpdates` to copy your numeric `chat.id`.
3. Paste both into **Plugins -> Telegram** and save.

---

## 7. Uploading Videos from the Publish Tab

- **Direct to TikTok Drafts**: Add the **Content Posting API** product and `video.upload` scope to your TikTok Sandbox app, reconnect TikTok in **Plugins**, then click **Send MP4 to TikTok Drafts** in **Publish**.
- **Direct Instagram Reels**: Install `cloudflared` once (`brew install cloudflared` on Mac, `winget install Cloudflare.cloudflared` on Windows, Cloudflare's packages on Linux), attach a local `.mp4` in **Publish**, and click **Publish MP4 to Instagram Reels**. The app opens a temporary HTTPS link for the selected video so Instagram can fetch it. Keep the link private while the tunnel is active.

