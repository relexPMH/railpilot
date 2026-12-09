export const startupDuration = 1200
const branchStart = 278
const tileSize = 80
const logoSize = tileSize * .84
const inset = (tileSize - logoSize) / 2
const routeShapes = [
  [61, 199, 89, 190, 126, 168, 149, 153, 159, 146, 169, 136, 179, 125, 202, 102, 228, 84, 251, 68, 308, 31],
  [68, 217, 100, 206, 140, 183, 163, 168, 174, 161, 184, 151, 194, 140, 217, 116, 244, 98, 268, 81, 326, 46],
  [149, 153, 169, 140, 161, 106, 136, 80, 104, 51],
]

export function startupGeometry(svg: string) {
  return [...svg.matchAll(/<path d="([^"]+)"/g)].map(([, path]) =>
    (path.match(/-?\d+(?:\.\d+)?/g) || []).map((value, index) =>
      (index % 2 === 0 ? 170 : 58) + inset + Number(value) * logoSize / 64))
}

export function shouldPlayStartup(startup: boolean, animations: boolean, reduced: boolean, visibility: string, navigation?: string) {
  return startup && animations && !reduced && visibility === 'visible' &&
    (navigation === undefined || navigation === 'navigate')
}

const mix = (from: number, to: number, amount: number) => from + (to - from) * amount
const fraction = (time: number, start: number, end: number) => Math.max(0, Math.min(1, (time - start) / (end - start)))
const smooth = (value: number) => value * value * (3 - 2 * value)
const fade = (time: number, start: number, end: number) => smooth(fraction(time, start, end))
const draw = (time: number, start: number, end: number) => {
  const progress = fraction(time, start, end)
  return mix(progress, smooth(progress), .3)
}

export function startupFrame(time: number, logoShapes: number[][]) {
  const morph = fade(time, 302, 986)
  const routeFade = 1 - fade(time, 541, 925)
  const paths = routeShapes.map((shape, index) => {
    const points = shape.map((value, coordinate) => mix(value, logoShapes[index][coordinate], morph).toFixed(2))
    const pair = (from: number) => points.slice(from, from + 2).join(' ')
    const head = `M${pair(0)} C${pair(2)} ${pair(4)} ${pair(6)}`
    return index === 2 ? `${head} L${pair(8)}` :
      `${head} C${pair(8)} ${pair(10)} ${pair(12)} C${pair(14)} ${pair(16)} ${pair(18)} L${pair(20)}`
  })
  return { paths, styles: {
    '--main-tip': draw(time, 8, 800),
    '--branch-tip': draw(time, branchStart, 970),
    '--main-ink': fade(time, 10, 87) * (1 - .34 * fade(time, branchStart, 625)) * routeFade,
    '--branch-ink': fade(time, branchStart, 366) * routeFade,
    '--rail-weight': mix(3.2, 5.5 * logoSize / 64, morph),
    '--mark-ink': fade(time, 545, 910),
    '--tile': fade(time, 593, 922),
    '--word': fade(time, 565, 933),
    '--home': fade(time, 1010, startupDuration),
  } }
}
