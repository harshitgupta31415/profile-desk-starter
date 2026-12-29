# Profile Desk

**A personal LinkedIn publishing dashboard you can run yourself.** Draft a post, preview an image, plan dates on a calendar and review your queue. Each hosted copy serves a single member.

**[Live dashboard on Vercel](https://profile-desk-one.vercel.app/)** · Owner sign-in required

[Try the demo without signing in](https://harshitgupta31415.github.io/profile-desk-starter/) · [Use this template](https://github.com/harshitgupta31415/profile-desk-starter/generate) · [Setup](#setup) · [Limits](#limits) · [API guide](API.md)

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fharshitgupta31415%2Fprofile-desk-starter)

## Run it from a clone

Install [Node.js](https://nodejs.org/) 22 or newer. Node 24 is recommended. Run these commands from a terminal.

```sh
git clone https://github.com/harshitgupta31415/profile-desk-starter.git
cd profile-desk-starter
npm start
```

Open [127.0.0.1:3000](http://127.0.0.1:3000). The demo runs without installing packages, connecting an account or entering secrets. Choose a date, open **Composer**, select **Try sample** and click **Add to demo queue**. Check the calendar and try adding the same post again.

**The demo is temporary.** Text and images stay in your tab. Reloading clears the demo queue. It cannot send a post. The GitHub Pages demo runs the same interface. No accounts, credentials or personal deployments are shared.

## Setup

For real publishing, deploy your own copy. Use one private project, one new private Blob store and your own LinkedIn developer app. The demo works without any of these steps.

### 1. Create a private deployment

Use **Deploy with Vercel** above or make a **private** copy using the GitHub template and import it into Vercel. Use the repository root and the Other preset. Keep the build settings from `vercel.json`. The hosted login is unavailable until the next steps are complete. Copy the stable production origin, such as `https://your-project.vercel.app`, from your own Vercel project.

Connect a new **private** [Vercel Blob](https://vercel.com/docs/vercel-blob) store to this project's **Production** environment only. Keep the default `BLOB` prefix. The SDK uses Vercel workload identity and `BLOB_STORE_ID`. No permanent read-write token is needed. Choose a storage region close to your functions.

### 2. Create your own secrets

In your local clone, run the following command. Enter the production origin from step 1 when prompted.

```sh
npm run setup
```

The command creates an ignored file named `.env.production.local`. It generates three independent random keys without displaying them and refuses to overwrite an existing file.

In Vercel, open **Project → Environment Variables → Add Environment Variable → Import .env**. Select that file. After importing, verify **Secret** and **Production only** before saving. Keep an encrypted backup of the file. **Never commit, upload to an issue or share the file in chat.** Never change the encryption key without migrating your data first.

| Setting | Purpose |
| --- | --- |
| `ORIGIN` | Exact stable HTTPS origin without a path or trailing slash |
| `DESK_ADMIN` | Private owner login and browser pairing |
| `DESK_KEY` | AES-256-GCM encryption for the private record |
| `DESK_INGRESS` | Restricted automation credential. Remove it from hosted settings if automation is unused |
| `DESK_LIVE` | Starts as `locked`. Only `enabled` permits queueing and publishing |
| `OWNER_NAME` | Optional extra name check for the first connection. The saved member ID controls all subsequent access |

Redeploy with these settings. To try a hosted preview without LinkedIn, proceed directly to step 4 and return here when ready.

### 3. Register LinkedIn

1. Open the [LinkedIn developer portal](https://www.linkedin.com/developers/apps). Create your own app, upload a logo and follow the [Page association requirements](https://www.linkedin.com/help/linkedin/answer/a548360/). Verify the association with your Page administrator. The Page registers the app. Only personal profiles can author posts here.
2. Review and adapt [the privacy page](docs/privacy.html) for your deployment. Use your production origin followed by `/privacy.html`. Register the exact callback URL printed by setup, ending in `/api/callback`.
3. Request [Share on LinkedIn](https://learn.microsoft.com/en-us/linkedin/consumer/integrations/self-serve/share-on-linkedin) and [Sign In with LinkedIn using OpenID Connect](https://learn.microsoft.com/en-us/linkedin/consumer/integrations/self-serve/sign-in-with-linkedin-v2). This app requests `openid`, `profile` and `w_member_social`. LinkedIn controls eligibility and access.
4. Add your own `LI_CLIENT_ID` and `LI_CLIENT_SECRET` as Vercel Production secrets. Redeploy. Never put them in browser code.

### 4. Pair a browser and check your account

Open your production URL and expand **Pair this browser**. In your trusted local checkout, run the command below. Confirm that it shows your own domain. Enter only the browser ID from your own tab.

```sh
npm run pair
```

Select **Finish pairing** within five minutes. Pairing replaces the previous session. **Lock** signs out the browser. Use the same helper to unlock again.

Under **Account**, choose **Connect LinkedIn**. Verify the member on the consent screen before accepting. The first connection pins the LinkedIn member ID. **Disconnect** clears the token and name while keeping that ID. Use a separate deployment and store for another member.

### 5. Test before going live

Use **Check preview** to validate a draft without saving or sending it. Check the account, expiry and pending jobs. Keep any other publisher from sending the same slot. To allow live delivery, explicitly set `DESK_LIVE` to `enabled` in Production and redeploy. Queue a post and choose **Publish now** when due, or use your own trusted scheduler with the [API](API.md). All live sends are public. A due time alone never starts a job.

## Limits

| Resource | Limit or behavior |
| --- | --- |
| Members | One personal profile per deployment. No organization posts, multi-user login or account switching |
| Text | 3,000 UTF-16 units. Some emoji count as two or more |
| Image | One PNG or JPEG, up to 3,000,000 bytes and 24 megapixels. Alt text of 1–300 characters required. Hosted images are normalized to JPEG up to 2,048 × 2,048 and must fit the encoded size limit |
| Other media | No video, document, carousel or remote media URL support |
| Scheduling | Future dates less than 90 days ahead. Manual or external delivery when due. No recurring scheduler included |
| Storage | One encrypted record under 16,000,000 bytes, including queued images and metadata. Completed posts keep delivery metadata and a duplicate digest. The queue can fill with only a few large images |
| Sessions | One active browser for up to 30 days. Pairing approval lasts five minutes |
| LinkedIn access | Typically [60 days](https://learn.microsoft.com/en-us/linkedin/shared/authentication/authorization-code-flow). Check the actual expiry and reconnect in the last week. No automatic renewal is assumed |
| Posting quota | Varies by developer app, member and endpoint. Check **Analytics → 24 hour quotas → posts-CREATE** in your developer portal. [API limits](https://learn.microsoft.com/en-us/linkedin/shared/api-guide/concepts/rate-limits) reset at midnight UTC. [LinkedIn posting restrictions](https://www.linkedin.com/help/linkedin/answer/a527226) also apply |
| Hosting | Check [Hobby eligibility](https://vercel.com/docs/plans/hobby) and [Blob usage](https://vercel.com/docs/vercel-blob/usage-and-pricing). At publication Hobby includes 1 GB storage, 10 GB Blob transfer, 10,000 simple and 2,000 advanced operations per month. Check current terms before deploying |

## Development

Run `npm run test:demo` with just Node to check the static server and local setup. To test the hosted API and build the production interface, run the following commands.

```sh
npm ci
npm test
npm run build
```

The demo uses `docs/` as a static site. The hosted build writes a separate `dist/` folder. Only public assets go into that build. The server lives in `api/` and `service.mjs`. Tests use isolated fixtures and simulated LinkedIn responses. Real posting access depends on your approved app. The default LinkedIn API version is `202609`. Review [version support](https://learn.microsoft.com/en-us/linkedin/marketing/versioning) before changing the optional `LI_VERSION`.

## License

[MIT](LICENSE) · [Third-party notices for DM Sans and Lucide](docs/NOTICE.txt). Independent project by [harshitgupta31415](https://github.com/harshitgupta31415).
