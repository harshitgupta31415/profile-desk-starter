import { get, put } from '@vercel/blob'
import { randomBytes, createHash, createCipheriv, createDecipheriv, timingSafeEqual } from 'node:crypto'
import sharp from 'sharp'
export const nonce = () => randomBytes(32).toString('hex')
export const hash = (x) => createHash('sha256').update(x).digest('hex')
export const equal = (a, b) => !!a && !!b && timingSafeEqual(Buffer.from(hash(a)), Buffer.from(hash(b)))
export function check(condition, status = 400, message = 'Invalid request') {
  if (!condition) throw Object.assign(new Error(message), { status, publicMessage: message })
}
export function seal(value, key) {
  const iv = randomBytes(12),
    c = createCipheriv('aes-256-gcm', Buffer.from(key, 'hex'), iv)
  return Buffer.concat([iv, c.update(JSON.stringify(value)), c.final(), c.getAuthTag()])
}
export function open(data, key) {
  const d = createDecipheriv('aes-256-gcm', Buffer.from(key, 'hex'), data.subarray(0, 12))
  d.setAuthTag(data.subarray(-16))
  return JSON.parse(Buffer.concat([d.update(data.subarray(12, -16)), d.final()]))
}
export async function database(key) {
  const path = 'desk-v1.bin',
    result = await get(path, { access: 'private', useCache: false })
  const state = result
    ? open(Buffer.from(await new Response(result.stream).arrayBuffer()), key)
    : { jobs: [] }
  let tag = result?.blob.etag
  return {
    state,
    save: async () => {
      const data = seal(state, key)
      check(data.length < 16e6, 413, 'Queue full')
      const saved = await put(path, data, {
        access: 'private',
        addRandomSuffix: false,
        allowOverwrite: !!tag,
        ...(tag ? { ifMatch: tag } : {}),
      })
      tag = saved.etag
    },
  }
}
const safeFetch = (url, options) =>
  fetch(url, { ...options, redirect: 'error', signal: AbortSignal.timeout(14000) })
export async function authorize(env, code) {
  const r = await safeFetch('https://www.linkedin.com/oauth/v2/accessToken', {
    method: 'POST',
    body: new URLSearchParams({
      code,
      grant_type: 'authorization_code',
      redirect_uri: env.ORIGIN + '/api/callback',
      client_id: env.LI_CLIENT_ID,
      client_secret: env.LI_CLIENT_SECRET,
    }),
  })
  check(r.ok, 401, 'LinkedIn declined connection')
  const { access_token: token, expires_in } = await r.json()
  check(token && Number(expires_in) > 60)
  const profile = await safeFetch('https://api.linkedin.com/v2/userinfo', {
    headers: { Authorization: 'Bearer ' + token },
  })
  check(profile.ok, 401, 'Check OpenID Connect product')
  const { sub, name } = await profile.json()
  check(typeof sub === 'string' && /^[\w-]{1,128}$/.test(sub))
  return { sub, name, token, expires: Date.now() + expires_in * 1000 }
}
export async function enqueue(db, { id, caption, image, alt, due, ...extra }) {
  check(Object.keys(extra).length === 0, 400, 'Only personal profile post fields are accepted')
  check(
    typeof id === 'string' &&
      /^[\w.-]{8,100}$/.test(id) &&
      typeof caption === 'string' &&
      caption.trim() &&
      caption.length <= 3000,
  )
  check(due === undefined || (Number.isSafeInteger(due) && due > 0 && due < Date.now() + 86400000 * 90))
  check(
    image === undefined
      ? alt === undefined
      : typeof image === 'string' &&
          image.length <= 4000000 &&
          typeof alt === 'string' &&
          alt.trim() &&
          alt.length <= 300,
  )
  let jpeg
  if (image !== undefined) {
    const bytes = Buffer.from(image, 'base64')
    check(bytes.toString('base64') === image)
    try {
      const img = sharp(bytes, { limitInputPixels: 24000000, failOn: 'warning' })
      check(['png', 'jpeg'].includes((await img.metadata()).format))
      jpeg = (
        await img
          .rotate()
          .resize(2048, 2048, { fit: 'inside', withoutEnlargement: true })
          .flatten({ background: 'white' })
          .jpeg()
          .toBuffer()
      ).toString('base64')
      check(jpeg.length < 4000000)
    } catch {
      check(false, 400, 'Invalid or oversized JPEG/PNG')
    }
  }
  const digest = hash(JSON.stringify([caption.trim().normalize('NFC').replace(/\r\n?/g, '\n'), jpeg]))
  const slot = db.state.jobs.find((j) => j.id === id)
  if (slot) {
    check(slot.digest === digest, 409, 'Key already used')
    return slot
  }
  const old = db.state.jobs.find((j) => j.digest === digest)
  if (old) return old
  const job = { id, digest, caption, jpeg, alt, due: due ?? Date.now(), status: 'queued' }
  db.state.jobs.unshift(job)
  await db.save()
  return job
}
export async function run(db, id, version = '202609') {
  const { jobs, account } = db.state,
    job = jobs.find((j) => j.id === id)
  check(job, 404)
  if (job.status !== 'queued') return job
  check(account?.expires > Date.now() + 60000, 409, 'Connect LinkedIn')
  check(
    db.state.owner && db.state.owner === account.sub && /^[\w-]{1,128}$/.test(account.sub),
    403,
    'Different LinkedIn profile',
  )
  check(job.due <= Date.now(), 409, 'Not due')
  check(!jobs.some((j) => ['sending', 'unknown'].includes(j.status)), 409, 'Review previous attempt')
  const author = 'urn:li:person:' + account.sub
  const Authorization = 'Bearer ' + account.token
  const api = (path, body) =>
    safeFetch('https://api.linkedin.com/rest/' + path, {
      method: 'POST',
      headers: {
        Authorization,
        'Content-Type': 'application/json',
        'LinkedIn-Version': version,
        'X-Restli-Protocol-Version': '2.0.0',
      },
      body: JSON.stringify(body),
    })
  const post = {
    author,
    commentary: job.caption.replace(/[\\|{}@[\]()<>#*~_]/g, '\\$&'),
    visibility: 'PUBLIC',
    distribution: {
      feedDistribution: 'MAIN_FEED',
      targetEntities: [],
      thirdPartyDistributionChannels: [],
    },
    lifecycleState: 'PUBLISHED',
    isReshareDisabledByAuthor: false,
  }
  if (job.jpeg) {
    const init = await api('images?action=initializeUpload', {
      initializeUploadRequest: { owner: author },
    })
    check(init.ok, 502, 'Image initialization failed')
    const {
      value: { uploadUrl, image },
    } = await init.json()
    const url = new URL(uploadUrl)
    check(
      url.protocol === 'https:' &&
        url.hostname.endsWith('.linkedin.com') &&
        !url.port &&
        /^urn:li:image:/.test(image),
    )
    const upload = await safeFetch(url, {
      method: 'PUT',
      headers: { Authorization, 'Content-Type': 'image/jpeg' },
      body: Buffer.from(job.jpeg, 'base64'),
    })
    check(upload.ok, 502, 'Image upload failed')
    post.content = { media: { id: image, altText: job.alt } }
  }
  job.status = 'sending'
  job.started = Date.now()
  await db.save() // Only the winning conditional write may send.
  try {
    const r = await api('posts', post)
    job.code = r.status
    job.urn = r.headers.get('x-restli-id')
    job.status =
      r.status === 201 && job.urn
        ? 'published'
        : [400, 401, 403, 422, 429].includes(r.status)
          ? 'rejected'
          : 'unknown'
    if (r.status === 401) account.expires = 0
    if (job.status === 'published') {
      delete job.jpeg
      delete job.caption
      delete job.alt
    }
  } catch {
    job.status = 'unknown'
  }
  await db.save()
  return job
}
