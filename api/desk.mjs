import { database, nonce, equal, hash, check, authorize, enqueue, run } from '../service.mjs'
const summary = ({ id, status, urn, code, due, started }) => ({ id, status, urn, code, due, started })
export default async function handler(req, res) {
  return route(req, res, database)
}
export async function route(req, res, storage) {
  res.setHeader('Cache-Control', 'private,no-store')
  res.setHeader('Referrer-Policy', 'no-referrer')
  const env = process.env,
    action = req.query.action
  const send = (obj) => res.status(200).json(obj)
  try {
    const keys = [env.DESK_KEY, env.DESK_ADMIN]
    if (env.DESK_INGRESS) keys.push(env.DESK_INGRESS)
    check(
      /^https:\/\/[^/]+$/.test(env.ORIGIN) &&
        new URL(env.ORIGIN).origin === env.ORIGIN &&
        req.headers.host === new URL(env.ORIGIN).host &&
        keys.every((k) => /^[a-f0-9]{64}$/.test(k)) &&
        new Set(keys).size === keys.length,
      503,
      'Complete the production settings and redeploy.',
    )
    const callback = env.ORIGIN + '/api/callback'
    const dbLoad = () => storage(env.DESK_KEY)
    if (action === 'callback') {
      const { state, code } = req.query
      const browser = req.headers.cookie?.match(/(?:^|; )__Host-desk=([a-f0-9]{64})/)?.[1]
      check(req.method === 'GET' && browser && typeof code === 'string' && typeof state === 'string')
      const db = await dbLoad(),
        pending = db.state.pending
      check(pending?.expires > Date.now() && equal(hash(browser + state), pending.digest), 403)
      delete db.state.pending
      await db.save()
      const account = await authorize(env, code)
      const normalized = (name) => name?.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase()
      check(
        db.state.owner || !env.OWNER_NAME || normalized(account.name) === normalized(env.OWNER_NAME),
        403,
        'Check your LinkedIn display name',
      )
      check(!db.state.owner || db.state.owner === account.sub, 403, 'Different LinkedIn profile')
      db.state.owner = account.sub
      db.state.account = account
      await db.save()
      res.setHeader('Set-Cookie', '__Host-desk=; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=0')
      return res.redirect(303, '/?connected=1')
    }
    check(req.method === 'POST' && req.headers['content-type']?.startsWith('application/json'), 405)
    check(!req.headers.origin || req.headers.origin === env.ORIGIN, 403)
    const auth = req.headers.authorization
    const ownerKey = equal(auth, 'Bearer ' + env.DESK_ADMIN)
    const ingress = env.DESK_INGRESS?.length >= 32 && equal(auth, 'Bearer ' + env.DESK_INGRESS)
    const cookie = req.headers.cookie?.match(/(?:^|; *)__Host-workspace=([a-f0-9]{64})(?:;|$)/)?.[1]
    const browser = !auth && req.headers.origin === env.ORIGIN
    const b = req.body || {},
      live = env.DESK_LIVE === 'enabled'
    const pairedLogin =
      action === 'login' && browser && typeof b.proof === 'string' && /^[a-f0-9]{64}$/.test(b.proof)
    check(
      ownerKey ||
        (ingress && ['queue', 'run', 'status', 'preview'].includes(action)) ||
        (browser && cookie) ||
        pairedLogin,
      401,
      'Access denied',
    )
    const db = await dbLoad(),
      s = db.state
    const admin =
      ownerKey ||
      !!(browser && cookie && s.session?.expires > Date.now() && equal(hash(cookie), s.session.digest))
    if (action === 'pair' && ownerKey) {
      check(typeof b.digest === 'string' && /^[a-f0-9]{64}$/.test(b.digest))
      s.pair = { digest: b.digest, expires: Date.now() + 300000 }
      await db.save()
      return send({ ok: true })
    }
    if (action === 'login') {
      check(
        req.headers.origin === env.ORIGIN &&
          (ownerKey ||
            (pairedLogin && s.pair?.expires > Date.now() && equal(hash(b.proof), s.pair.digest))),
        401,
        'Access denied',
      )
      const session = nonce()
      s.session = { digest: hash(session), expires: Date.now() + 2592000000 }
      delete s.pair
      delete s.pending
      await db.save()
      res.setHeader(
        'Set-Cookie',
        '__Host-workspace=' + session + '; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=2592000',
      )
      return send({ ok: true })
    }
    check(admin || ingress, 401, 'Access denied')
    if (action === 'logout') {
      delete s.session
      delete s.pair
      delete s.pending
      await db.save()
      res.setHeader(
        'Set-Cookie',
        '__Host-workspace=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0',
      )
      return send({ ok: true })
    }
    if (action === 'connect') {
      check(env.LI_CLIENT_ID && env.LI_CLIENT_SECRET, 409, 'Add LinkedIn credentials in Vercel')
      const browser = nonce(),
        state = nonce()
      s.pending = { digest: hash(browser + state), expires: Date.now() + 600000 }
      await db.save()
      res.setHeader(
        'Set-Cookie',
        '__Host-desk=' + browser + '; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=600',
      )
      return send({
        url:
          'https://www.linkedin.com/oauth/v2/authorization?' +
          new URLSearchParams({
            response_type: 'code',
            client_id: env.LI_CLIENT_ID,
            redirect_uri: callback,
            state,
            scope: 'openid profile w_member_social',
          }),
      })
    }
    if (action === 'status')
      return send({
        live,
        oauthReady: !!(env.LI_CLIENT_ID && env.LI_CLIENT_SECRET),
        name: admin ? s.account?.name : undefined,
        expires: s.account?.expires,
        jobs: s.jobs.filter((j) => admin || j.id === b.id).map(summary),
      })
    if (action === 'preview') {
      const jobs = s.jobs.slice()
      const job = await enqueue({ state: { jobs }, save: async () => {} }, b)
      return send({
        id: job.id,
        due: job.due,
        status: 'preview',
        duplicate: s.jobs.includes(job),
        imageBytes: job.jpeg ? Buffer.byteLength(job.jpeg, 'base64') : 0,
        scheduled: job.due > Date.now(),
      })
    }
    if (action === 'run' || action === 'queue') check(live, 423, 'Live publishing is locked')
    if (action === 'queue') {
      check(
        s.account?.expires > Date.now() + 60000 && s.account.sub === s.owner,
        409,
        'Reconnect LinkedIn before queueing',
      )
      return send(summary(await enqueue(db, b)))
    }
    if (action === 'run') {
      check(Object.keys(b).length === 1 && typeof b.id === 'string')
      return send(summary(await run(db, b.id, env.LI_VERSION)))
    }
    if (action === 'disconnect') {
      delete s.pending
      delete s.account
      await db.save()
      return send({ ok: true })
    }
    if (action === 'resolve') {
      const j = s.jobs.find((j) => j.id === b.id)
      check(
        j &&
          ['sending', 'unknown', 'rejected', 'queued'].includes(j.status) &&
          (!j.started || Date.now() - j.started > 600000),
        409,
        'Wait ten minutes before review',
      )
      check(['published', 'cancelled', 'queued'].includes(b.status) && b.confirmed === true)
      j.status = b.status
      if (j.status !== 'queued') {
        delete j.jpeg
        delete j.caption
        delete j.alt
      }
      await db.save()
      return send(summary(j))
    }
    check(false, 404)
  } catch (e) {
    res
      .status(e.publicMessage ? e.status : 503)
      .json({
        error: e.publicMessage || 'Check status before continuing. Storage or provider unavailable.',
      })
  }
}
