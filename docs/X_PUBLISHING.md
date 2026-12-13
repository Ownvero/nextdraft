# Publish a video to X (Twitter)

Nextdraft can post one local MP4 directly to your X account. X analytics and video publishing use separate permissions. You can connect publishing on Windows, macOS or Linux.

## Connect your account

1. Open **Publish** in Nextdraft, then expand **X / Twitter**. Copy the callback URL. Keep Nextdraft open.
2. In the [X Developer Console](https://console.x.com/), create an app or use one you control. Enable OAuth 2.0 in the user authentication settings, select **Native App** and allow read and write access. Register the exact callback URL shown in Nextdraft, including its port. The default is `http://127.0.0.1:3000/api/plugins/x/callback`. See the [X app setup guide](https://docs.x.com/fundamentals/developer-apps).
3. Copy the **OAuth 2.0 Client ID** into Nextdraft. A native app uses a public client ID. Keep any API keys, client secrets and bearer tokens out of this field.
4. Select **Create sign-in link**, then **Authorise X / Twitter**. Approve the permissions in a browser on the same computer. Return to Nextdraft and verify the @handle. Use **Check connection** if it has not appeared.
5. Check your balance first. X can charge credits for account lookup and posting. See [X API pricing](https://docs.x.com/x-api/getting-started/pricing).

Nextdraft uses [OAuth with PKCE](https://docs.x.com/fundamentals/authentication/oauth-2-0/authorization-code) and requests user and post read access, post creation, media upload and token refresh. It stores credentials in the local file `data/publishing/x.oauth`. Protect this file like a password and keep it out of shared archives.

## Publish

Attach an MP4 to a project. In **X / Twitter**, check the account, edit the post text and choose **Review X post**. Confirm the filename and text to post immediately. A date in the content plan does not delay a direct post. Keep the app open while X processes the video. Use **View on X** to check the result.

- Nextdraft accepts MP4 videos up to 512 MB. [X's account limits](https://docs.x.com/x-api/posts/create-post) also apply to video duration.
- Nextdraft accepts up to 280 characters in the text field. X counts links, emoji and some scripts differently, so X may still ask for shorter text.
- If X does not confirm publication, check your profile before retrying to avoid duplicate posts. Nextdraft never retries the final post automatically.

## Troubleshooting and disconnection

- **Sign-in failed**. Check that the callback includes `127.0.0.1` and the exact port. Cancel sign-in and create a new link if it is older than ten minutes. Only the newest link works.
- **Access denied**. Verify app permissions and API credits, then disconnect and reconnect to grant the updated permissions.
- **Changing account**. Choose **Disconnect** to remove the local credentials. To withdraw the app's authorisation at X too, revoke its access in X's connected apps settings. Existing posts remain on X.
