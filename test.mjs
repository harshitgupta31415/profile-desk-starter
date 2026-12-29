import test from 'node:test'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import { route } from './api/desk.mjs'
import { nonce, seal, open } from './service.mjs'
const env = process.env
Object.assign(env, {
  ORIGIN: 'https://example.com',
  DESK_ADMIN: nonce(),
  DESK_KEY: nonce(),
  DESK_INGRESS: nonce(),
  LI_CLIENT_ID: 'mock',
  LI_CLIENT_SECRET: 'mock',
})
let stored = { jobs: [] },
  seq = 0
function storage() {
  const state = structuredClone(stored)
  let version = seq
  return {
    state,
    save: async () => {
      assert.equal(version, seq)
      stored = structuredClone(state)
      version = ++seq
    },
  }
}
async function call(action, body = {}, token = env.DESK_ADMIN, cookie, query = {}) {
  const res = {
    code: 200,
    setHeader(k, v) {
      this[k] = v
    },
    status(c) {
      this.code = c
      return this
    },
    json(b) {
      this.body = b
    },
    redirect(c) {
      this.code = c
    },
  }
  await route(
    {
      query: { action, ...query },
      method: action === 'callback' ? 'GET' : 'POST',
      headers: {
        host: 'example.com',
        origin: env.ORIGIN,
        authorization: token ? 'Bearer ' + token : undefined,
        'content-type': 'application/json',
        cookie,
      },
      body,
    },
    res,
    storage,
  )
  return res
}
test('encrypted storage authenticates edits', () => {
  const data = seal({ ok: true }, env.DESK_KEY)
  assert.ok(open(data, env.DESK_KEY).ok)
  data[14] ^= 1
  assert.throws(() => open(data, env.DESK_KEY))
})
test('owner, OAuth, queue and delivery through API handler', async () => {
  let posts = [],
    mode = 201,
    sub = 'owner',
    name = 'Another Member'
  global.fetch = async (url, o) => {
    const u = new URL(url)
    if (u.pathname.endsWith('/accessToken'))
      return Response.json({ access_token: 'fixture', expires_in: 3600 })
    if (u.pathname.endsWith('/userinfo')) return Response.json({ sub, name })
    if (u.pathname === '/rest/images')
      return Response.json({
        value: { image: 'urn:li:image:mock', uploadUrl: 'https://www.linkedin.com/upload' },
      })
    if (u.pathname === '/upload') {
      assert.equal(o.method, 'PUT')
      return new Response()
    }
    assert.equal(u.pathname, '/rest/posts')
    posts.push(JSON.parse(o.body))
    if (mode === 0) throw Error('timeout')
    return new Response(null, { status: mode, headers: { 'x-restli-id': 'urn:li:share:123' } })
  }
  const automation = env.DESK_INGRESS
  env.DESK_LIVE = 'locked'
  const sample = { id: 'example-slot', caption: 'Dry run', due: Date.now() + 600000 }
  assert.equal((await call('queue', sample, automation)).code, 423)
  assert.equal((await call('run', sample, automation)).code, 423)
  assert.equal((await call('preview', sample, automation)).body.scheduled, true)
  assert.equal(stored.jobs.length, 0)
  env.DESK_LIVE = 'enabled' // mocked transport only
  assert.equal((await call('queue', {}, 'wrong')).code, 401)
  assert.equal((await call('connect', {}, automation)).code, 401)
  async function connect(expected) {
    const r = await call('connect'),
      cookie = r['Set-Cookie'].split(';')[0]
    const query = new URL(r.body.url).searchParams
    assert.equal(query.get('scope'), 'openid profile w_member_social')
    assert.equal(query.get('redirect_uri'), env.ORIGIN + '/api/callback')
    const state = query.get('state')
    const finish = (s) => call('callback', {}, '', cookie, { state: s, code: 'mock' })
    assert.equal((await finish('wrong')).code, 403)
    assert.equal((await finish(state)).code, expected)
    assert.equal((await finish(state)).code, 403)
  }
  env.OWNER_NAME = 'Example Member'
  await connect(403)
  assert.equal(stored.owner, undefined)
  delete env.OWNER_NAME
  name = 'Example Member'
  await connect(303)
  sub = 'another'
  await connect(403)
  const id = 'first-test-slot',
    caption = 'Hello World'
  assert.equal(
    (await call('queue', { id, caption, author: 'urn:li:organization:123' }, automation)).code,
    400,
  )
  const image = (
    await sharp({ create: { width: 3, height: 3, channels: 3, background: 'white' } })
      .png()
      .toBuffer()
  ).toString('base64')
  assert.equal((await call('queue', { id, caption, image }, automation)).code, 400)
  const add = () => call('queue', { id, caption, image, alt: 'White square' }, automation)
  await add()
  await add()
  assert.equal(
    (await call('queue', { id: 'other-slot', caption, image, alt: 'Different description' }, automation))
      .body.id,
    id,
  )
  assert.equal(stored.jobs.length, 1)
  assert.equal((await call('queue', { id, caption }, automation)).code, 409)
  const run = () => call('run', { id }, automation)
  stored.account.sub = 'another'
  assert.equal((await run()).code, 403)
  assert.equal(posts.length, 0)
  stored.account.sub = 'owner'
  await Promise.all([run(), run()])
  await run()
  assert.equal(posts.length, 1)
  assert.equal(posts[0].author, 'urn:li:person:owner')
  assert.equal(posts[0].content.media.altText, 'White square')
  assert.equal(stored.jobs[0].status, 'published')
  const text = { id: 'next-slot', caption: 'Second post' }
  await call('queue', sample, automation)
  assert.equal((await call('run', { id: sample.id }, automation)).code, 409)
  assert.equal(posts.length, 1)
  assert.equal((await call('queue', { ...sample, id: 'alternate-id' }, automation)).body.id, sample.id)
  assert.equal((await call('queue', { ...sample, id }, automation)).code, 409)
  await call('queue', text, automation)
  await call('run', { id: text.id }, automation)
  assert.equal(posts[1].commentary, text.caption)
  assert.equal(posts[1].content, undefined)
  assert.equal(stored.jobs[0].status, 'published')
  mode = 0
  const third = { id: 'timeout-slot', caption: 'Uncertain post' }
  await call('queue', third, automation)
  assert.equal((await call('run', { id: third.id }, automation)).body.status, 'unknown')
  await call('run', { id: third.id }, automation)
  assert.equal(posts.length, 3)
  assert.equal((await call('resolve', text, automation)).code, 401)
  assert.equal((await call('disconnect')).code, 200)
  assert.equal(stored.account, undefined)
})
test('single-use browser pairing, session isolation and logout', async () => {
  const proof = nonce(),
    digest = (await import('./service.mjs')).hash(proof)
  assert.equal((await call('pair', { digest }, env.DESK_INGRESS)).code, 401)
  assert.equal((await call('pair', { digest })).code, 200)
  assert.equal((await call('login', { proof: nonce() }, '')).code, 401)
  const login = await call('login', { proof }, '')
  assert.equal(login.code, 200)
  assert.match(login['Set-Cookie'], /HttpOnly; Secure; SameSite=Strict/)
  const cookie = login['Set-Cookie'].split(';')[0]
  assert.equal((await call('login', { proof }, '')).code, 401)
  assert.equal((await call('status', {}, '', cookie)).code, 200)
  assert.equal((await call('disconnect', {}, env.DESK_INGRESS, cookie)).code, 401)
  assert.equal((await call('logout', {}, '', cookie)).code, 200)
  assert.equal((await call('status', {}, '', cookie)).code, 401)
})

test('missing, weak and duplicated production keys fail before storage', async () => {
  Object.assign(process.env, { ORIGIN: 'https://example.com', DESK_KEY: '', DESK_ADMIN: '' })
  const res = {
    setHeader() {},
    status(n) {
      this.code = n
      return this
    },
    json() {},
  }
  let touched = false
  for (const val of ['', 'test', '0'.repeat(64)]) {
    process.env.DESK_KEY = val
    process.env.DESK_ADMIN = val
    await route(
      { query: { action: 'status' }, headers: { host: 'example.com' }, method: 'POST' },
      res,
      () => {
        touched = true
      },
    )
    assert.equal(res.code, 503)
    assert.equal(touched, false)
  }
})
