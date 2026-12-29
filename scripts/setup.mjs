import { randomBytes } from 'node:crypto'
import { writeFile } from 'node:fs/promises'
import { createInterface } from 'node:readline/promises'
import { resolve } from 'node:path'

let origin = process.argv[2]
if (!origin) {
  const rl = createInterface({ input: process.stdin, output: process.stdout })
  try {
    origin = await rl.question('Paste your own production HTTPS origin (no path) > ')
  } finally {
    rl.close()
  }
}
origin = origin.trim().replace(/\/$/, '')
let url
try {
  url = new URL(origin)
} catch {}
if (
  !url ||
  url.protocol !== 'https:' ||
  url.origin !== origin ||
  !url.hostname.includes('.') ||
  url.hostname.endsWith('.github.io')
) {
  console.error('Use only your own exact HTTPS deployment origin, without a path, query or credentials.')
  process.exit(1)
}
const filename = resolve('.env.production.local')
const values = ['ORIGIN=' + origin, 'DESK_LIVE=locked']
for (const name of ['DESK_KEY', 'DESK_ADMIN', 'DESK_INGRESS']) {
  values.push(name + '=' + randomBytes(32).toString('hex'))
}
try {
  await writeFile(filename, values.join('\n') + '\n', { flag: 'wx', mode: 0o600 })
} catch (error) {
  if (error.code !== 'EEXIST') throw error
  console.error(
    'Existing .env.production.local left intact. Never replace the encryption key on an active store.',
  )
  process.exit(1)
}
console.log('Created .env.production.local. Keep it private and make an encrypted backup.')
console.log(
  'Import it as Secrets for Production only in your project. Connect a new private Blob store, then redeploy.',
)
console.log('Privacy page   ' + origin + '/privacy.html')
console.log('OAuth callback ' + origin + '/api/callback')
console.log('After deploying, use npm run pair to unlock the dashboard.')
