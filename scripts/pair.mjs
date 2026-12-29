import { readFile } from 'node:fs/promises'
import { createInterface } from 'node:readline/promises'
import { parseEnv } from 'node:util'

async function pair() {
  const config = parseEnv(await readFile('.env.production.local', 'utf8'))
  const dest = new URL(config.ORIGIN)
  if (
    dest.protocol !== 'https:' ||
    dest.origin !== config.ORIGIN ||
    !/^[a-f0-9]{64}$/.test(config.DESK_ADMIN)
  )
    throw Error()
  const rl = createInterface({ input: process.stdin, output: process.stdout })
  let digest
  try {
    console.log('Approve only an ID from your own browser at ' + dest.origin)
    digest = (await rl.question('Browser ID > ')).trim()
  } finally {
    rl.close()
  }
  if (!/^[a-f0-9]{64}$/.test(digest)) throw Error()
  const response = await fetch(dest.origin + '/api/desk?action=pair', {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(30000),
    headers: { Authorization: 'Bearer ' + config.DESK_ADMIN, 'Content-Type': 'application/json' },
    body: JSON.stringify({ digest }),
  })
  if (!response.ok || !(await response.json()).ok) throw Error()
  console.log('Choose Finish pairing in that browser within five minutes.')
}
pair().catch(() => {
  console.error('Could not pair. Check your deployment, private settings file and browser ID.')
  process.exitCode = 1
})
