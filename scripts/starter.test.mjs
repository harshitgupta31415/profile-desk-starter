import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { readFile, mkdtemp, unlink, rmdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseEnv } from 'node:util'
import { route } from '../api/desk.mjs'

const script = (name) => fileURLToPath(new URL(name + '.mjs', import.meta.url))
test('setup generates distinct private keys once, with no keys in the terminal', async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), 'profile-desk-'))
  const envfile = join(cwd, '.env.production.local')
  t.after(async () => {
    await unlink(envfile).catch(() => {})
    await rmdir(cwd)
  })
  const run = (origin) =>
    spawnSync(process.execPath, [script('setup'), origin], { cwd, encoding: 'utf8' })
  for (const bad of [
    'http://example.com',
    'https://example.com/path',
    'https://user@example.com',
    'https://example.github.io',
  ])
    assert.notEqual(run(bad).status, 0)
  const result = run('https://example.com/')
  assert.equal(result.status, 0)
  const contents = await readFile(envfile, 'utf8')
  const e = parseEnv(contents)
  assert.equal(e.ORIGIN, 'https://example.com')
  assert.equal(e.DESK_LIVE, 'locked')
  const secrets = [e.DESK_ADMIN, e.DESK_KEY, e.DESK_INGRESS]
  assert.equal(new Set(secrets).size, 3)
  for (const secret of secrets) {
    assert.ok(/^[a-f0-9]{64}$/.test(secret))
    assert.ok(!(result.stdout + result.stderr).includes(secret))
  }
  assert.notEqual(run(e.ORIGIN).status, 0)
  assert.ok((await readFile(envfile, 'utf8')) === contents)
})
test(
  'the standalone demo serves only public files and blocks outbound API calls',
  { timeout: 15000 },
  async (t) => {
    const child = spawn(process.execPath, [script('demo')], {
      env: { ...process.env, PORT: '0' },
      stdio: ['ignore', 'pipe', 'inherit'],
    })
    t.after(() => {
      child.kill()
    })
    const [line] = await once(child.stdout, 'data')
    const origin = line.toString().match(/http:\/\/127\.0\.0\.1:\d+/)[0]
    const home = await fetch(origin)
    assert.match(await home.text(), /data-mode="demo"/)
    assert.match(home.headers.get('content-security-policy'), /connect-src 'none'/)
    for (const path of [
      '.env.production.local',
      'api/desk?action=status',
      'api/callback',
      'service.mjs',
      'package.json',
      '.git/config',
      'scripts/setup.mjs',
    ])
      assert.equal((await fetch(origin + '/' + path)).status, 404)
    for (const path of [
      'mark.svg',
      'icons.svg',
      'flight.svg',
      'dm-sans.woff2',
      'privacy.html',
      'desk.css',
      'desk.js',
      'NOTICE.txt',
    ])
      assert.equal((await fetch(origin + '/' + path)).status, 200)
  },
)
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
