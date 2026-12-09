import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { shouldPlayStartup, startupDuration, startupFrame, startupGeometry } from '../src/startupMotion.ts'

const read = path => readFile(new URL(path, import.meta.url))
const icon = await read('../public/icons/railpilot-1.5.svg')
const shape = startupGeometry(icon.toString())

test('startup plays on an enabled cold navigation and respects both motion settings', () => {
  assert.equal(shouldPlayStartup(true, true, false, 'visible', 'navigate'), true)
  assert.equal(shouldPlayStartup(false, true, false, 'visible', 'navigate'), false)
  assert.equal(shouldPlayStartup(true, false, false, 'visible', 'navigate'), false)
  assert.equal(shouldPlayStartup(true, true, true, 'visible', 'navigate'), false)
  assert.equal(shouldPlayStartup(true, true, false, 'hidden', 'navigate'), false)
  assert.equal(shouldPlayStartup(true, true, false, 'visible', 'reload'), false)
  assert.equal(shouldPlayStartup(true, true, false, 'visible', 'back_forward'), false)
})

test('the 1.2 second animation overlaps the branch and brand reveal and settles on the application icon', () => {
  const { styles: split } = startupFrame(278, shape)
  assert(split['--main-tip'] > .3 && split['--main-tip'] < .35)
  assert.equal(split['--branch-tip'], 0)
  const { styles: overlap } = startupFrame(660, shape)
  for (const stage of ['--main-ink', '--branch-ink', '--mark-ink', '--word']) assert(overlap[stage] > 0)
  assert(overlap['--branch-tip'] < 1)
  const complete = startupFrame(startupDuration, shape)
  assert.equal(startupDuration, 1200)
  assert.equal(complete.styles['--home'], 1)
  assert.deepEqual(complete.paths, startupFrame(986, shape).paths)
  assert.deepEqual(complete.paths.map(path => path.match(/\d+\.\d+/g).map(Number)),
    shape.map(path => path.map(value => +value.toFixed(2))))
  assert.deepEqual(shape[0].slice(6, 8), shape[2].slice(0, 2))
})

test('the PWA keeps its existing install identity and serves the new icons at each declared size', async () => {
  const manifest = JSON.parse(await read('../public/manifest.webmanifest'))
  assert.equal(manifest.id, '/')
  assert.equal(manifest.scope, '/')
  assert.equal(manifest.start_url, '/')
  assert.equal(manifest.display, 'standalone')
  const html = (await read('../index.html')).toString()
  assert.match(html, /apple-touch-icon" href="\/icons\/railpilot-1\.5-180\.png"/)
  assert.match(html, /image\/svg\+xml" href="\/icons\/railpilot-1\.5\.svg"/)
  assert(manifest.icons.some(icon => icon.purpose === 'maskable'))
  for (const icon of [...manifest.icons, { src: '/icons/railpilot-1.5-180.png', sizes: '180x180' }]) {
    const bytes = await read('../public' + icon.src)
    assert.equal(`${bytes.readUInt32BE(16)}x${bytes.readUInt32BE(20)}`, icon.sizes)
  }
})
