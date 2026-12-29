# Profile Desk API

Use these routes from a trusted server or local client with a secret store. Keep automation keys off public pages. Use the separate `DESK_INGRESS` key. It can preview, inspect a known job, queue and run. Owner actions require the owner credential or a paired browser.

Send **POST** requests to your production origin at `/api/desk?action=ACTION` with JSON and a bearer token injected at runtime. Never log authorization headers, OAuth codes, member tokens or image contents. Do not follow redirects with secrets.

## Try a safe preview

Set `ORIGIN` and `DESK_INGRESS` securely in your process environment first. This example is for Node.js. It sends no content to LinkedIn.

```js
const { ORIGIN, DESK_INGRESS } = process.env
if (!DESK_INGRESS || new URL(ORIGIN).protocol !== 'https:') throw Error('Check your environment')
const result = await fetch(new URL('/api/desk?action=preview', ORIGIN), {
  method: 'POST',
  redirect: 'error',
  headers: {
    'Content-Type': 'application/json',
    Authorization: 'Bearer ' + DESK_INGRESS
  },
  body: JSON.stringify({ id: 'preview-only', caption: 'Check a draft' })
})
console.log(result.status, await result.json())
```

## Workflow

| Action | JSON body | Result |
| --- | --- | --- |
| `status` | `{"id":"my-slot-0001"}` | Returns the matching job, `live`, `oauthReady` and, if connected, `expires` in Unix milliseconds. Only the owner can list all jobs |
| `preview` | `{"id":"my-slot-0001","caption":"A draft"}` | Validates in memory. Check `duplicate`, the returned ID and `scheduled` |
| `queue` | Same shape as preview | Saves the approved item only when connected and live. Omitted `due` makes it eligible immediately |
| `run` | `{"id":"my-slot-0001"}` | **Publishes publicly** if live, due and connected. Check both `published` and a LinkedIn URN |

- Use one stable ID for every attempt at a slot. IDs accept 8–100 ASCII letters, digits, underscores, dots and hyphens. The same ID cannot be reused with different content. Normalized text and image duplicates can return a different existing ID, even after cancellation. Stop and review it.
- Optional `due` is an integer in Unix milliseconds. Use a future time under 90 days away. To include an image, provide standard base64 in `image` without a data URL prefix and a description in `alt`. See [all size limits](README.md#limits).
- Set one scheduler to call `run` when due. Never run in parallel with another publishing provider for the same slot. Conditional writes protect a single store, not other apps.
- A 401 means authorization failed and a 423 means live delivery is locked. A 409 can indicate a schedule, duplicate or account conflict. After any error, query status before continuing. Never retry with a new ID.
- If a job says `sending` or `unknown`, later sends are held. Inspect LinkedIn activity, wait at least ten minutes from the attempt and use History to reconcile. Leave unresolved when uncertain. Review rejected jobs manually. A 200 response alone does not prove delivery.
