import { mkdir, readFile, writeFile, copyFile } from 'node:fs/promises'

const target = new URL('../dist/', import.meta.url)
await mkdir(target, { recursive: true })
const shell = await readFile(new URL('../docs/index.html', import.meta.url), 'utf8')
if (!shell.includes('data-mode="demo"')) throw Error('Missing demo mode marker')
await writeFile(new URL('index.html', target), shell.replace('data-mode="demo"', 'data-mode="hosted"'))
for (const file of [
  'desk.css',
  'desk.js',
  'privacy.html',
  'mark.svg',
  'flight.svg',
  'icons.svg',
  'dm-sans.woff2',
  'NOTICE.txt',
]) {
  await copyFile(new URL('../docs/' + file, import.meta.url), new URL(file, target))
}
console.log('Hosted UI built. Publishing stays locked unless explicitly enabled.')
