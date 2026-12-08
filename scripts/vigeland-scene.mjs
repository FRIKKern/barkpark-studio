#!/usr/bin/env node
// Draws the sign-in page's park scene: Vigelandsparken in Frognerparken, Oslo, as a 384 × 216
// pixel-art SVG, at dusk (light) and at night (dark). Same method as the Barkpark park scenes
// (docs/brand/park-scene-*.svg): one <path> per colour made of 1-pixel-high runs, crisp edges,
// stepped CSS animation that stops for prefers-reduced-motion. Maske, the walker and the birds
// are those scenes' own sprites and timings, read from docs/brand/park-scene-*.svg.
//
//   node scripts/vigeland-scene.mjs    writes app/src/assets/vigeland-dusk.svg and vigeland-night.svg,
//                                      and copies docs/brand/mark.svg beside them for the card
import {copyFileSync, mkdirSync, readFileSync, writeFileSync} from 'node:fs'

const W = 384
const H = 216
const brand = new URL('../docs/brand/', import.meta.url)
// The app serves only files under app/ (Vite's allow list), so the page's art is written there.
const assets = new URL('../app/src/assets/', import.meta.url)

// A small seeded random, so every run draws the same scene.
const rand = (seed) => () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32)

const PALETTES = {
  dusk: {
    title: 'Vigelandsparken at dusk',
    sky: ['#aeb0d2', '#bdb7d6', '#cdbfd6', '#dcc6d0', '#e8cdc6', '#f0d5c0', '#f5dfc2', '#f8e6c8'],
    sun: '#fff5da', glow: '#ffd08b', cloud: '#c3b6cf', cloudLit: '#ead2c8',
    farHill: '#bfb3c4', farHill2: '#b1a7b9', wood: '#9a9a8c', wood2: '#8a8b7c', woodDark: '#787a6c',
    church: '#a26c56', churchDark: '#7d5747', spire: '#5f6866', roofs: '#c4a690',
    tree: '#8e9473', tree2: '#7b8263', treeDark: '#646b52', treeLit: '#a8ab85', trunk: '#6d5a48', birch: '#ece4d4',
    granite: '#d6cbb7', granite2: '#c2b6a2', graniteDark: '#a39885', graniteShade: '#8c8272', sculpture: '#7a7268',
    stair: '#cbbfa9', stairEdge: '#b2a690',
    lawn: '#a3a57c', lawn2: '#979a72', lawnDark: '#8a8d68', gravel: '#e6d8bf', gravelEdge: '#d4c4a8',
    promenade: '#efe2c9', promenade2: '#e3d3b8', lantern: '#5d5650', lamp: '#f7e2a9', lampGlow: '#f7e2a9',
    bench: '#a77858', benchDark: '#765c49',
    border: '#e9dcc3', borderInk: '#8b7b68', borderInk2: '#b7a68e',
    person: ['#7a6f8c', '#a26c56', '#6f8173', '#c08a6a', '#5d6b85'], skin: '#d9ae8e', legs: '#5d5650',
    bird: '#6f6472', star: null,
  },
  night: {
    title: 'Vigelandsparken at night',
    sky: ['#0f1628', '#131b2f', '#162036', '#1a263e', '#1f2c46', '#25334e', '#2c3a55', '#34425c'],
    sun: '#f4eff2', glow: '#4a5f8f', cloud: '#2a3550', cloudLit: '#3a4865',
    farHill: '#26314a', farHill2: '#222c43', wood: '#1f2a3c', wood2: '#1b2536', woodDark: '#162030',
    church: '#3b3848', churchDark: '#2c2a38', spire: '#33405a', roofs: '#2f3446',
    tree: '#2b3a40', tree2: '#243237', treeDark: '#1c282d', treeLit: '#3a4b4c', trunk: '#2a2a33', birch: '#8a9290',
    granite: '#7e8798', granite2: '#6b7487', graniteDark: '#555e72', graniteShade: '#444c5e', sculpture: '#39404f',
    stair: '#687186', stairEdge: '#566074',
    lawn: '#2c3d3c', lawn2: '#273736', lawnDark: '#213030', gravel: '#4c5568', gravelEdge: '#424a5d',
    promenade: '#465066', promenade2: '#3d465b', lantern: '#1d2433', lamp: '#ffe1ac', lampGlow: '#f9db99',
    bench: '#6a5a50', benchDark: '#4e423c',
    border: '#1d2a40', borderInk: '#8392aa', borderInk2: '#4e6077',
    person: ['#8495aa', '#a7a1b5', '#7a8eab', '#b2a8a9', '#698079'], skin: '#c58c73', legs: '#1d2433',
    bird: '#8392aa', star: ['#f4eff2', '#c0cbe2', '#9cabf4'],
  },
}

function draw(mode) {
  const P = PALETTES[mode]
  const night = mode === 'night'
  const grid = Array.from({length: H}, () => new Array(W).fill(null))
  const px = (x, y, c) => x >= 0 && x < W && y >= 0 && y < H && c && (grid[y][x] = c)
  const rect = (x, y, w, h, c) => { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) px(x + i, y + j, c) }
  const disc = (cx, cy, r, c, squash = 1) => {
    for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) if (x * x + (y * y) / (squash * squash) <= r * r + r * 0.6) px(cx + x, cy + y, c)
  }
  const R = rand(mode === 'dusk' ? 7 : 7)

  // Sky: eight bands from the top, a checkered seam between each pair (the Barkpark scenes' sky).
  const skyEnd = 132
  const band = Math.ceil(skyEnd / P.sky.length)
  for (let y = 0; y < skyEnd; y++) {
    const i = Math.min(P.sky.length - 1, Math.floor(y / band))
    const seam = y % band === 0 && i > 0
    for (let x = 0; x < W; x++) px(x, y, seam && (x + y) % 2 ? P.sky[i - 1] : P.sky[i])
  }
  // Sun low over the western hills at dusk; a moon and stars at night.
  const sun = night ? {x: 300, y: 30, r: 4} : {x: 300, y: 104, r: 5}
  for (const [r, step] of [[22, 4], [16, 3], [11, 2]]) // glow: sparse rings of the glow colour
    for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) {
      const d = x * x + y * y
      if (d <= r * r && (x + y) % step === 0 && y % 2 === 0 && (!night || (x * 3 + y) % 5 === 0)) px(sun.x + x, sun.y + y, P.glow)
    }
  disc(sun.x, sun.y, sun.r, P.sun)
  if (night) {
    px(sun.x + 1, sun.y - 1, '#d8d4dc'); px(sun.x - 2, sun.y + 1, '#d8d4dc')
    for (let n = 0; n < 90; n++) {
      const x = Math.floor(R() * W), y = Math.floor(R() * 104)
      if (Math.abs(x - sun.x) < 10 && Math.abs(y - sun.y) < 10) continue
      px(x, y, P.star[n % 3])
    }
  }

  // Far hills to the north-west (Holmenkollen): a lilac ridge, then a wooded one with tree bumps.
  const ridge = (x, base, amp, f) => Math.round(base - amp * (0.55 * Math.sin(x / (37 * f)) + 0.3 * Math.sin(x / (13 * f) + 1.7) + 0.15 * Math.sin(x / (5 * f) + 0.4)))
  for (let x = 0; x < W; x++) {
    const t = ridge(x, 112, 9, 1.3) - Math.round(Math.max(0, 14 - Math.abs(x - 330) / 3) * 0.6) // the ridge rises to Holmenkollen
    for (let y = t; y < H; y++) px(x, y, y === t ? P.farHill2 : P.farHill)
    const u = ridge(x + 90, 124, 5, 0.9) + (R() < 0.35 ? -1 : 0)
    for (let y = u; y < H; y++) px(x, y, y < u + 2 ? P.wood2 : y < 134 ? P.wood : y === 134 ? P.lawnDark : P.lawn2)
  }
  // Uranienborg church's tower and spire, left.
  const cx = 52
  rect(cx - 3, 108, 7, 24, P.church); rect(cx + 2, 108, 2, 24, P.churchDark)
  rect(cx - 4, 106, 9, 2, P.churchDark)
  for (let i = 0; i < 18; i++) { const half = Math.max(0, Math.floor((18 - i) / 5)); rect(cx - half, 105 - i, half * 2 + 1, 1, P.spire) }
  rect(cx, 84, 1, 3, P.spire); px(cx - 1, 85, P.spire); px(cx + 1, 85, P.spire)
  rect(cx - 1, 113, 2, 3, night ? P.lamp : P.churchDark)
  rect(cx - 9, 118, 6, 14, P.church); rect(cx - 9, 116, 6, 2, P.churchDark)

  // Rounded trees: a crown of three shades, lit from the low sun on the right.
  const tree = (x, y, r, birch = false) => {
    rect(x, y + r - 1, 2, 10, birch ? P.birch : P.trunk)
    if (birch) for (let j = 0; j < 10; j += 3) px(x, y + r + j, P.trunk)
    disc(x, y, r, P.treeDark, 0.85)
    disc(x - 1, y - 1, r - 1, P.tree2, 0.85)
    disc(x - 2, y - 2, Math.max(1, r - 3), P.tree, 0.85)
    for (let n = 0; n < r * 3; n++) {
      const a = R() * Math.PI * 2, d = R() * (r - 1)
      px(Math.round(x + Math.cos(a) * d), Math.round(y + Math.sin(a) * d * 0.85), n % 3 ? P.tree : P.treeLit)
    }
    for (let n = 0; n < r; n++) px(x + r - 2 - Math.floor(R() * 3), y - Math.floor(R() * r) + 2, P.treeLit)
  }
  // The back row of trees along the terraces.
  for (const [x, y, r] of [[8, 124, 10], [26, 128, 9], [74, 126, 10], [94, 130, 8], [112, 134, 7], [270, 134, 7], [289, 130, 8], [309, 126, 10], [356, 128, 9], [376, 124, 10]]) tree(x, y, r)

  // The Monolith's plateau: three granite terraces with stairs, then the Monolith on its plinth.
  const mid = 192
  const terrace = (y, h, half, c, edge) => {
    rect(mid - half, y, half * 2, h, c)
    rect(mid - half, y, half * 2, 1, edge)
    for (let x = mid - half; x < mid + half; x += 2) px(x, y + h - 1, P.graniteShade)
  }
  terrace(146, 8, 104, P.granite2, P.granite)
  terrace(140, 6, 72, P.granite, P.granite)
  terrace(134, 6, 44, P.granite2, P.granite)
  // Stairs down the middle and at the sides: alternating tread and riser rows.
  for (const [x, w] of [[mid - 9, 18], [mid - 66, 10], [mid + 56, 10]])
    for (let y = 134; y < 154; y++) rect(x, y, w, 1, y % 2 ? P.stairEdge : P.stair)
  // The Monolith: a carved column, tapering at the top, with a stepped plinth.
  rect(mid - 9, 128, 18, 6, P.granite2); rect(mid - 9, 128, 18, 1, P.granite); rect(mid - 6, 124, 12, 4, P.granite)
  rect(mid + 3, 124, 3, 4, P.graniteDark)
  for (let y = 66; y < 124; y++) {
    const half = y < 70 ? 2 : 3
    rect(mid - half, y, half * 2 + 1, 1, P.granite)
    px(mid + half, y, P.graniteDark); px(mid + half - 1, y, P.granite2)
    // Carved figures: a loose weave of shade pixels up the column.
    if ((y * 7) % 3 === 0) px(mid - half + ((y * 5) % (half * 2)), y, P.graniteShade)
    if ((y * 3) % 4 === 1) px(mid - half + 1 + ((y * 3) % 3), y, P.granite2)
  }
  rect(mid - 1, 64, 3, 2, P.granite)
  if (!night) for (let y = 70; y < 124; y += 1) px(mid - 3, y, '#ece3d3') // lit by the low sun
  // Sculpture groups on the terraces: small stylized silhouettes, not portraits.
  const group = (x, y, kind) => {
    const c = P.sculpture
    if (kind === 0) { rect(x, y - 3, 2, 3, c); rect(x + 2, y - 2, 2, 2, c); px(x, y - 4, c) }
    else if (kind === 1) { rect(x, y - 2, 4, 2, c); px(x + 1, y - 3, c); px(x + 3, y - 4, c); rect(x + 3, y - 3, 1, 1, c) }
    else { rect(x, y - 4, 1, 4, c); rect(x + 2, y - 3, 1, 3, c); px(x + 1, y - 2, c); px(x, y - 5, c); px(x + 2, y - 4, c) }
    rect(x - 1, y, 6, 1, P.graniteDark)
  }
  let k = 0
  for (const x of [154, 166, 178, 204, 216, 228]) group(x, 133, k++ % 3)
  for (const x of [128, 140, 236, 248]) group(x, 139, k++ % 3)
  for (const x of [98, 112, 160, 222, 270, 284]) group(x, 145, k++ % 3)

  // The balustrade along the front terrace, with lantern posts.
  const bal = 154
  rect(mid - 104, bal, 208, 2, P.granite)
  for (let x = mid - 104; x < mid + 104; x += 3) rect(x, bal + 2, 1, 3, P.granite2)
  rect(mid - 104, bal + 5, 208, 1, P.graniteDark)
  const lanterns = []
  for (const x of [mid - 100, mid - 70, mid - 40, mid - 14, mid + 13, mid + 39, mid + 69, mid + 99]) {
    rect(x, bal - 8, 1, 8, P.lantern); rect(x - 1, bal - 11, 3, 3, P.lantern); px(x, bal - 10, P.lamp)
    lanterns.push([x, bal - 10])
  }

  // Lawns crossed by long diagonal gravel paths that meet at the stairs.
  for (let y = bal + 6; y < 194; y++) for (let x = 0; x < W; x++) px(x, y, (x * 31 + y * 17) % 97 === 0 ? P.lawnDark : Math.floor((y - bal) / 5) % 2 ? P.lawn2 : P.lawn)
  const paths = []
  const path = (x0, y0, x1, y1, w) => {
    const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0))
    for (let i = 0; i <= steps; i++) {
      const x = Math.round(x0 + ((x1 - x0) * i) / steps), y = Math.round(y0 + ((y1 - y0) * i) / steps)
      const ww = Math.round(w * (0.5 + (0.5 * (y - y0)) / Math.max(1, y1 - y0)))
      rect(x - ww, y, ww * 2, 1, P.gravel); px(x - ww - 1, y, P.gravelEdge); px(x + ww, y, P.gravelEdge)
    }
    paths.push([x0, y0, x1, y1])
  }
  path(mid - 8, bal + 6, -30, 194, 5)
  path(mid + 8, bal + 6, 414, 194, 5)
  path(mid - 120, bal + 6, -10, 176, 3)
  path(mid + 120, bal + 6, 394, 176, 3)
  for (let y = bal + 6; y < 194; y++) { const half = 8 + Math.round((y - bal - 6) / 3); rect(mid - half, y, half * 2, 1, P.gravel); px(mid - half - 1, y, P.gravelEdge); px(mid + half, y, P.gravelEdge) }
  // Trees on the lawns, both sides, with a birch on each.
  for (const [x, y, r, b] of [[14, 160, 12], [48, 170, 9, true], [84, 164, 7], [300, 164, 7], [336, 170, 9, true], [370, 160, 12]]) tree(x, y, r, b)

  // The promenade in front, a bench, and the knitted border.
  for (let y = 194; y < 206; y++) for (let x = 0; x < W; x++) px(x, y, y === 194 ? P.gravelEdge : (x * 7 + y * 13) % 61 === 0 ? P.promenade2 : P.promenade)
  const bx = 262
  rect(bx, 193, 18, 2, P.bench); rect(bx, 196, 18, 2, P.bench); rect(bx + 1, 198, 1, 4, P.benchDark); rect(bx + 16, 198, 1, 4, P.benchDark); rect(bx, 195, 18, 1, P.benchDark)
  // Border: a Selbu-style band of eight-petal stars and diamonds, ink on cream.
  for (let y = 206; y < H; y++) for (let x = 0; x < W; x++) px(x, y, P.border)
  rect(0, 206, W, 1, P.borderInk2); rect(0, 215, W, 1, P.borderInk2)
  const star = ['..x.x..', 'x.x.x.x', '.xx.xx.', 'xx...xx', '.xx.xx.', 'x.x.x.x', '..x.x..']
  for (let x0 = 2; x0 < W; x0 += 12) {
    star.forEach((row, j) => [...row].forEach((ch, i) => ch === 'x' && px(x0 + i, 207 + j + 0, P.borderInk)))
    for (const [i, j] of [[9, 210], [10, 209], [10, 211], [11, 210]]) px(x0 + i, j, P.borderInk2)
  }
  return {grid, lanterns, paths, P}
}

// One <path> per colour. Equal runs on rows below each other merge into one rectangle.
function toPaths(grid) {
  const used = grid.map((row) => row.map(() => false))
  const byColour = new Map()
  for (let y = 0; y < H; y++) {
    let x = 0
    while (x < W) {
      if (used[y][x]) { x++; continue }
      const c = grid[y][x]
      let e = x + 1
      while (e < W && grid[y][e] === c && !used[y][e]) e++
      if (c) {
        const w = e - x
        const same = (yy) => grid[yy][x] === c && [...Array(w).keys()].every((i) => grid[yy][x + i] === c && !used[yy][x + i]) && (x + w === W || grid[yy][x + w] !== c)
        let h = 1
        while (y + h < H && same(y + h)) h++
        for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) used[y + j][x + i] = true
        byColour.set(c, (byColour.get(c) ?? '') + `M${x} ${y}h${w}v${h}h-${w}z`)
      }
      x = e
    }
  }
  return [...byColour].map(([c, d]) => `<path fill="${c}" d="${d}"/>`).join('\n')
}

// The Barkpark scenes' sprites, styles and timings, read from the Athens scene of the same mode.
function borrowed(mode) {
  const src = readFileSync(new URL(`park-scene-${mode === 'dusk' ? 'light' : 'dark'}.svg`, brand), 'utf8')
  const style = src.split('<style>')[1].split('</style>')[0]
  const keep = style.split('\n').filter((l) => /maske|walker|flight|flock|wings|bird-/.test(l)).join('\n')
  const defs = src.split('\n').filter((l) => /^<g id="(maske|walker)-/.test(l)).join('\n')
  const body = src.split('\n')
  const line = (re) => body.find((l) => re.test(l))
  return {
    style: keep,
    defs,
    flock: line(/^<g class="motion"><g class="flock-x">/),
    walker: line(/^<g class="walker"/).replace(/^<g class="walker" transform="translate\(0 \d+\)">/, '<g class="walker" transform="translate(0 180)">'),
    maske: line(/^<g class="maske"/).replace(/^<g class="maske" transform="translate\(0 \d+\)">/, '<g class="maske" transform="translate(0 190)">'),
  }
}

function svg(mode) {
  const {grid, lanterns, paths, P} = draw(mode)
  const b = borrowed(mode)
  const night = mode === 'night'
  const R = rand(11)
  // Clouds: soft pixel clouds that drift east and come round again.
  const cloudShape = (w) => {
    let d = ''
    const rows = [[0.3, 0.5], [0.1, 0.85], [0, 1], [0.2, 0.7]]
    rows.forEach(([a, z], y) => (d += `M${Math.round(a * w)} ${y}h${Math.round((z - a) * w)}v1h-${Math.round((z - a) * w)}z`))
    return d
  }
  const clouds = [[30, 22, 26, 140], [150, 40, 18, 170], [250, 14, 30, 120], [330, 52, 20, 200], [90, 64, 16, 230]]
  const cloudCss = clouds.map(([x, , w, s], i) => `@keyframes cloud-${i}{0%{transform:translateX(0)}100%{transform:translateX(${W + w + 40}px)}}\n.cloud-${i}{animation:cloud-${i} ${s}s steps(${W + w + 40},end) infinite;animation-delay:-${Math.round(((x + w) / (W + w + 40)) * s)}s}`).join('\n')
  const cloudSvg = clouds.map(([x, y, w], i) => `<g transform="translate(${-w - 20} ${y})"><g class="cloud cloud-${i}" style="--x:${x + w + 20}px"><path fill="${P.cloud}" d="${cloudShape(w)}"/><path fill="${P.cloudLit}" d="M${Math.round(0.35 * w)} 0h${Math.round(0.12 * w)}v1h-${Math.round(0.12 * w)}z"/></g></g>`).join('')
  // People on the diagonal paths: tiny figures walking from the lawn's edge up to the stairs and back.
  const walkers = paths.flatMap(([x0, y0, x1, y1], i) => [0, 1].map((n) => {
    const s = 46 + i * 9 + n * 13
    const dir = (i + n) % 2 === 0
    const [ax, ay, zx, zy] = dir ? [x1, y1, x0, y0] : [x0, y0, x1, y1]
    const steps = Math.max(Math.abs(zx - ax), Math.abs(zy - ay))
    const name = `stroll-${i}-${n}`
    const off = Math.round(R() * s)
    const shirt = P.person[(i * 2 + n) % P.person.length]
    return {
      css: `@keyframes ${name}{0%{transform:translate(${ax}px,${ay - 6}px)}100%{transform:translate(${zx}px,${zy - 6}px)}}\n.${name}{animation:${name} ${s}s steps(${steps},end) infinite;animation-delay:-${off}s}`,
      svg: `<g class="${name}"><path fill="${P.skin}" d="M0 0h1v1h-1z"/><path fill="${shirt}" d="M0 1h2v2h-2z"/><path fill="${P.legs}" d="M0 3h1v2h-1zM1 3h1v1h-1z"/></g>`,
      still: `<g transform="translate(${Math.round(ax + (zx - ax) * 0.4)} ${Math.round(ay + (zy - ay) * 0.4) - 6})"><path fill="${P.skin}" d="M0 0h1v1h-1z"/><path fill="${shirt}" d="M0 1h2v2h-2z"/><path fill="${P.legs}" d="M0 3h1v2h-1zM1 3h1v1h-1z"/></g>`,
    }
  }))
  // Lanterns: at night they glow and flicker a little; at dusk they are just lit.
  const glow = lanterns.map(([x, y], i) => `<g class="lamp lamp-${i % 3}">${night ? `<path fill="${P.lampGlow}" opacity="0.12" d="M${x - 4} ${y - 2}h9v5h-9zM${x - 2} ${y - 4}h5v2h-5zM${x - 2} ${y + 3}h5v2h-5z"/>` : ''}<path fill="${P.lampGlow}" opacity="${night ? 0.4 : 0.18}" d="M${x - 2} ${y - 1}h5v3h-5zM${x - 1} ${y - 2}h3v1h-3zM${x - 1} ${y + 2}h3v1h-3z"/></g>`).join('')
  const twinkle = night ? Array.from({length: 14}, (_, i) => {
    const x = Math.floor(R() * W), y = Math.floor(R() * 90)
    return `<g class="twinkle tw-${i % 4}"><path fill="#f4eff2" d="M${x} ${y - 1}h1v3h-1zM${x - 1} ${y}h3v1h-3z"/></g>`
  }).join('') : ''
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W * 2}" height="${H * 2}" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMax slice" shape-rendering="crispEdges" role="img" aria-labelledby="title desc">
<title id="title">${P.title}</title>
<desc id="desc">The Monolith rises from its granite terraces in Vigelandsparken, Oslo, with sculpture groups on the steps, lanterns on the balustrade and long gravel paths across the lawns. Uranienborg church and the Holmenkollen ridge stand behind the trees. Maske trots along the promenade while a walker and their dog pass the bench.</desc>
<style>
.motion{display:none}
.frame,.wings,.mote{opacity:0}
.route,.facing{transform-origin:0 0}
.cloud{transform:translateX(var(--x))}
@media (prefers-reduced-motion:no-preference){
.still{display:none}
.motion{display:inline}
${b.style}
${cloudCss}
${walkers.map((w) => w.css).join('\n')}
@keyframes lamp{0%,100%{opacity:1}46%{opacity:.7}52%{opacity:1}81%{opacity:.85}}
.lamp-0{animation:lamp 4.3s steps(1,end) infinite}.lamp-1{animation:lamp 5.9s steps(1,end) infinite -2s}.lamp-2{animation:lamp 7.1s steps(1,end) infinite -4s}
@keyframes twinkle{0%,100%{opacity:0}40%,60%{opacity:.9}}
.tw-0{animation:twinkle 5s steps(4,end) infinite}.tw-1{animation:twinkle 7s steps(4,end) infinite -3s}.tw-2{animation:twinkle 9s steps(4,end) infinite -5s}.tw-3{animation:twinkle 11s steps(4,end) infinite -8s}
}
@media (prefers-reduced-motion:reduce){.motion{display:none}.still{display:inline}.twinkle{opacity:0}}
</style>
<defs>
<clipPath id="park"><path d="M0 0h${W}v${H}H0z"/></clipPath>
${b.defs}
</defs>
<g clip-path="url(#park)">
${toPaths(grid)}
<g class="clouds">${cloudSvg}</g>
${twinkle}
<g transform="translate(0 18)">${b.flock}</g>
${glow}
<g class="motion">${walkers.map((w) => w.svg).join('')}</g>
<g class="still">${walkers.map((w) => w.still).join('')}</g>
${b.walker}
${b.maske}
</g>
</svg>
`
}

mkdirSync(assets, {recursive: true})
copyFileSync(new URL('mark.svg', brand), new URL('mark.svg', assets))
for (const mode of ['dusk', 'night']) {
  const out = new URL(`vigeland-${mode}.svg`, assets)
  const text = svg(mode)
  writeFileSync(out, text)
  console.log(`${out.pathname}: ${(text.length / 1024).toFixed(1)} KB`)
}
