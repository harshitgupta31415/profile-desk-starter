import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'

const port = Number(process.env.PORT || 3000)
const types = {
  'index.html': 'text/html',
  'privacy.html': 'text/html',
  'desk.css': 'text/css',
  'desk.js': 'text/javascript',
  'mark.svg': 'image/svg+xml',
  'flight.svg': 'image/svg+xml',
  'icons.svg': 'image/svg+xml',
  'dm-sans.woff2': 'font/woff2',
  'NOTICE.txt': 'text/plain',
}
const server = createServer(async (req, res) => {
  const path = req.url.split('?')[0]
  const name = path === '/' ? 'index.html' : path.slice(1)
  if (!['GET', 'HEAD'].includes(req.method) || !Object.hasOwn(types, name)) {
    res.writeHead(404).end()
    return
  }
  try {
    const data = await readFile(new URL('../docs/' + name, import.meta.url))
    res
      .writeHead(200, {
        'Content-Type': types[name] + '; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy':
          "default-src 'self'; connect-src 'none'; img-src 'self' blob:; frame-ancestors 'none'; form-action 'none'; base-uri 'none'; object-src 'none'",
      })
      .end(data)
  } catch {
    res.writeHead(500).end('Could not load demo assets.')
  }
})
server.on('error', (e) => {
  console.error(
    e.code === 'EADDRINUSE'
      ? 'Port already in use. Set PORT to another number and run npm start again.'
      : 'Unable to start the demo. Check PORT.',
  )
  process.exitCode = 1
})
server.listen(port, '127.0.0.1', () => {
  console.log('Profile Desk demo    http://127.0.0.1:' + server.address().port)
  console.log('Browser only. No account or keys required. Press Ctrl+C to stop.')
})
