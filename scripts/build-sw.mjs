import { createHash } from 'node:crypto'
import { readFile, readdir, writeFile } from 'node:fs/promises'
import { relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

if (process.env.VERCEL_ENV === 'production' && !/^https:\/\/[^/]+\/.+/.test(process.env.VITE_RAILPILOT_CONTACT_URL ?? '')) {
  throw new Error('Production builds require a public HTTPS contact page in VITE_RAILPILOT_CONTACT_URL.')
}

const dist = new URL('../dist/', import.meta.url)
const html = await readFile(new URL('index.html', dist))
const shell = (await readdir(dist, { recursive: true, withFileTypes: true }))
  .filter(entry => entry.isFile() && !['sw.js', 'index.html'].includes(entry.name) && !/^shell-[a-f0-9]+\.html$/.test(entry.name))
  .map(entry => '/' + relative(fileURLToPath(dist), entry.parentPath)
    .split(sep).filter(Boolean).concat(entry.name).join('/'))
  .sort()
const template = await readFile(new URL('./service-worker.js', import.meta.url), 'utf8')
const release = createHash('sha256').update(template).update(html)
for (const path of shell) {
  release.update(path)
  release.update(await readFile(new URL('.' + path, dist)))
}
const version = release.digest('hex').slice(0, 20)
const entry = '/assets/shell-' + version + '.html'
await writeFile(new URL('.' + entry, dist), html)
await writeFile(new URL('sw.js', dist), template
  .replace('__RELEASE__', version)
  .replace('__ENTRY__', entry)
  .replace('__SHELL__', JSON.stringify([...shell, entry])))
