# Upload to YouTube

Nextdraft uses the same setup on Windows, Linux and macOS. Each creator connects a Google Cloud project they control. A channel handle or analytics API key can retrieve public stats, but Google requires separate consent to upload videos.

## Connect once

1. Open a project in Nextdraft. Open **Publish** and expand **YouTube**. Copy the callback URL shown on your computer. Leave Nextdraft running.
2. In [Google Cloud](https://console.cloud.google.com/apis/library/youtube.googleapis.com), select or create a project and enable **YouTube Data API v3**.
3. In [Google Auth Platform](https://console.cloud.google.com/auth/overview), configure the app name, support email and audience. If you choose **External** and **Testing**, add your Google account as a test user. Under **Data Access**, add the scopes `https://www.googleapis.com/auth/youtube.readonly` and `https://www.googleapis.com/auth/youtube.upload`. Nextdraft uses them to show the channel you selected and upload videos you approve.
4. In [Clients](https://console.cloud.google.com/auth/clients), create an OAuth client of type **Web application**. Paste the callback under **Authorised redirect URIs**. Copy the exact address including the port and path. For example, a default installation uses `http://127.0.0.1:3000/api/plugins/youtube/callback`.
5. Copy the client ID and secret into Nextdraft. Choose **Create sign-in link**, then **Authorise YouTube**. Use your system browser on this computer. Select the Google account and YouTube channel you want to upload to. Grant both permissions.
6. Return to **Publish** and choose **Check connection** if the channel name has not appeared. Check the name before uploading. To switch accounts, disconnect and sign in again.

## Send a video

1. Select or render an MP4. The project title and caption in **Publish** become the YouTube title and description. Use a title of 1–100 characters and a description up to 5,000 UTF-8 bytes. Neither field accepts angle brackets. See [YouTube's upload requirements](https://developers.google.com/youtube/terms/required-minimum-functionality#uploading-videos).
2. Choose **Private**, **Unlisted** or **Public** and tell YouTube whether the video is made for kids. For a first test, keep it private.
3. Choose **Review YouTube upload**. Verify the file, channel, audience and visibility, then confirm. This starts the upload immediately. Saving a date in the local content plan does not schedule a YouTube upload.
4. Keep Nextdraft running until it returns a video link. Check the result and processing status in [YouTube Studio](https://studio.youtube.com/). If a connection drops, check Studio before trying again to avoid duplicates.

## Troubleshooting and privacy

- **Redirect URI mismatch** usually means the Google client and Nextdraft use different hosts, ports or paths. Use the exact address in the app. Register it again if you change the port. The [Google web authorization guide](https://developers.google.com/identity/protocols/oauth2/web-server) explains the matching rules.
- **Expired sign-in** can occur when an authorisation link is more than ten minutes old or has already been used. Create a new link. For an external app in Testing, [Google expires refresh tokens after seven days](https://developers.google.com/identity/protocols/oauth2#expiration). Reconnect to continue uploading.
- **Upload denied** can mean a missing permission, a disabled API or a quota limit. Check the selected project and channel. The uploader uses Google's [resumable upload protocol](https://developers.google.com/youtube/data/guides/using_resumable_upload_protocol) to retry interrupted chunks during a transfer. Closing the server ends that transfer.
- **Keep credentials private.** Nextdraft stores your OAuth settings and refresh token in `data/publishing/youtube.oauth` on this computer, outside the shared project database. The file is unencrypted. Protect your user account and backups. Never distribute your data folder or paste your secret into a chat. **Disconnect** deletes Nextdraft's saved connection. You can also [remove the grant in your Google Account](https://myaccount.google.com/connections).
