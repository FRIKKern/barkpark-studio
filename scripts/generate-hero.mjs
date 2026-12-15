// One illustrated article, from draft to published. Run from anywhere with
// node scripts/generate-hero.mjs [--check]. All three files share one drawing.
import {mkdirSync, readFileSync, writeFileSync} from 'node:fs'

const file = (path) => new URL('../' + path, import.meta.url)
const theme = {
  light: {
    paper: '#ffffff',
    rail: '#f7f7f7',
    selected: '#efefef',
    ink: '#141414',
    quiet: '#575757',
    rule: '#d4d4d4',
    edge: '#c1c1c1',
    shadow: '#dedede',
    press: '#404040',
    ok: '#187040',
    warn: '#895100',
    pink: '#a72e52',
  },
  dark: {
    paper: '#181818',
    rail: '#121212',
    selected: '#2c2c2c',
    ink: '#ededed',
    quiet: '#bcbcbc',
    rule: '#2d2d2d',
    edge: '#444444',
    shadow: '#333333',
    press: '#bcbcbc',
    ok: '#3fcf8e',
    warn: '#e9b95c',
    pink: '#ff91ac',
  },
}
const colors = (mode) =>
  'svg{' +
  Object.entries(theme[mode])
    .map(([k, v]) => `--${k}:${v}`)
    .join(';') +
  '}'
const font = (name) => {
  const bytes = readFileSync(file(`scripts/hero/${name.replace(' ', '')}-var-latin.woff2`))
  return `@font-face{font-family:"${name}";src:url(data:font/woff2;base64,${bytes.toString('base64')}) format("woff2");font-weight:100 900}`
}

// Times in milliseconds, shared by the input, preview, validation and footer.
// Every state is a half-open interval. Only the last frame is drawn without CSS
// animation, including in a reduced-motion <img>.
const loop = 20600
const titleSaved = 3640,
  bodySaved = 9280,
  tagSaved = 13160
const press = 15740,
  publishing = 15900,
  published = 16960
const css = []
const step = 'steps(1,end)'
const glide = 'cubic-bezier(.2,.8,.2,1)'
function track(content, points, ease = step, duration = loop) {
  const name = 'f' + css.length
  const frames = points.map(([at, rule]) => `${+((100 * at) / duration).toFixed(5)}%{${rule}}`).join('')
  css.push(`@keyframes ${name}{${frames}}\n.${name}{${points.at(-1)[1]};animation:${name} ${duration}ms ${ease} infinite}`)
  return `<g class="${name}">${content}</g>`
}

function during(start, end, content) {
  if (!content) return ''
  const points = [[0, start ? 'opacity:0' : 'opacity:1']]
  if (start) points.push([start, 'opacity:1'])
  if (end < loop) points.push([end, 'opacity:0'])
  return track(content, points)
}

function sequence(...frames) {
  return frames.map(([start, content], i) => during(start, frames[i + 1]?.[0] ?? loop, content)).join('')
}

function rise(time, content) {
  const y = (n) => `transform:translateY(${n}px)`
  return track(
    content,
    [
      [0, y(6)],
      [time, y(6)],
      [time + 220, y(0)],
    ],
    glide,
  )
}

const fill = (c) => (c.startsWith('#') ? c : `var(--${c})`)
const rose = '#e5577a'
const path = (d, color) => `<path fill="${fill(color)}" d="${d}"/>`
const rect = (x, y, w, h, c) => path(`M${x} ${y}h${w}v${h}h-${w}z`, c)
const cut = (x, y, w, h, c) => path(`M${x + 4} ${y}h${w - 8}v2h2v2h2v${h - 8}h-2v2h-2v2h-${w - 8}v-2h-2v-2h-2v-${h - 8}h2v-2h2z`, c)
const box = (x, y, w, h, c, edge) => (edge ? cut(x, y, w, h, edge) + cut(x + 1, y + 1, w - 2, h - 2, c) : cut(x, y, w, h, c))
const group = (x, y, s) => `<g transform="translate(${x} ${y})">${s}</g>`
const text = (x, y, s, size = 15, weight = 450, c = 'ink', anchor = 'start', extra = '') =>
  `<text x="${x}" y="${y}" font-size="${size}" font-weight="${weight}" fill="${fill(c)}" text-anchor="${anchor}"${extra}>${s}</text>`
const label = (x, y, s, c = 'quiet', anchor = 'start') => text(x, y, s, 12, 520, c, anchor, ' class="mono"')
const end = (x, y, s, c = 'quiet') => label(x, y, s, c, 'end')

// Each cell is a 2 px stitch. Join adjacent stitches of the same ink.
function pixels(x, y, rows, inks) {
  const result = {}
  rows.forEach((row, j) => {
    for (const run of row.matchAll(/([^ .])\1*/g)) {
      const color = inks[run[1]]
      const width = run[0].length * 2
      result[color] = (result[color] || '') + `M${x + run.index * 2} ${y + j * 2}h${width}v2h-${width}z`
    }
  })
  return (
    '<g shape-rendering="crispEdges">' +
    Object.entries(result)
      .map(([color, d]) => path(d, color))
      .join('') +
    '</g>'
  )
}

const glyphs = {
  check: '......#/.....#./....#../#..#.../.##....',
  plus: '...#.../...#.../...#.../#######/...#.../...#.../...#...',
  close: '#...#/.#.#./..#../.#.#./#...#',
  down: '#.....#/.#...#./..#.#../...#...',
  author: '..####../.#....#./.#....#./..####../......../..####../.#....#./#......#',
  tag: '####..../#...#.../#.#..#../#.....#./.#.....#/..#...#./...#.#../....#...',
  clock: '..####../.#....#./#...#..#/#...#..#/#...##.#/#......#/.#....#./..####..',
  search: '.####.../#....#../#....#../#....#../#....#../.####.../......#./.......#',
  expand: '..#####/.....##/....#.#/...#..#/..#...#/.#...../#......',
  upload: '...#.../..###../.#.#.#./#..#..#/...#.../...#.../......./#######',
  list: '#.######/......../#.######/......../#.######',
  link: '....###/...#..#/.##...#/#..#.#./#...##./#..#.../###....',
  eye: '...###.../.##...##./#...#...#/#..###..#/#...#...#/.##...##./...###...',
  menu: '#..#..#',
}
const icon = (name, x, y, c = 'ink') => pixels(x, y, glyphs[name].split('/'), {'#': c})

function navbar() {
  // Studio's three fields send a rose stitch to the corresponding line on the page.
  let mark = rect(26, 24, 6, 20, 'ink') + rect(38, 24, 14, 20, 'edge')
  for (const [i, time] of [titleSaved, bodySaved, tagSaved].entries()) {
    const y = 26 + 6 * i
    mark += rect(28, y, 2, 2, 'paper') + rect(40, y, 10, 2, 'ink')
    mark += during(
      time - 360,
      time + 360,
      track(
        rect(28, y, 4, 2, rose),
        [
          [0, 'transform:translateX(0px)'],
          [time - 360, 'transform:translateX(0px)'],
          [time + 360, 'transform:translateX(18px)'],
        ],
        'steps(9,end)',
      ),
    )
  }
  return (
    mark +
    rect(44, 26, 4, 2, rose) +
    text(62, 40, 'Barkpark Studio', 16, 650) +
    box(272, 18, 96, 32, 'selected') +
    text(320, 39, 'Structure', 14, 600, 'ink', 'middle') +
    text(386, 39, 'Presentation', 14, 500, 'quiet') +
    text(496, 39, 'Media', 14, 500, 'quiet') +
    text(560, 39, 'Releases', 14, 500, 'quiet') +
    icon('plus', 690, 28) +
    icon('search', 730, 26) +
    box(770, 18, 32, 32, 'ink') +
    text(786, 39, 'ID', 14, 600, 'paper', 'middle') +
    rect(9, 60, 810, 1, 'rule')
  )
}

function structure() {
  let s = text(26, 94, 'Content', 16, 640) + icon('plus', 156, 82, 'quiet')
  s += icon('down', 26, 134) + text(50, 144, 'Articles', 15, 610) + end(172, 144, '3')
  s += rect(32, 158, 1, 95, 'edge')
  for (let i = 0; i < 3; i++) s += rect(32, 176 + 38 * i, 10, 1, 'edge')
  s += box(44, 160, 134, 34, 'selected') + rect(44, 164, 2, 26, rose)
  s += sequence([0, text(56, 182, headline[0][1], 15, 600)], [titleSaved, text(56, 182, headline.at(-1)[1], 15, 600)])
  s += text(56, 220, 'Harbour lights', 15, 450, 'quiet') + text(56, 258, 'Island guide', 15, 450, 'quiet')
  s += icon('author', 26, 289, 'quiet') + text(52, 302, 'Authors', 15, 540) + end(172, 302, '2')
  s += icon('tag', 26, 329, 'quiet') + text(52, 342, 'Releases', 15, 540) + end(172, 342, '1')
  return s + icon('clock', 26, 456, 'quiet') + text(52, 470, 'History', 14, 530, 'quiet')
}

// The preview follows typing before the save, as in visual-editing.spec.ts.
// A tspan keeps the caret attached to the last glyph, even during font loading.
function keystrokes(initial, suffix, times) {
  // Spaces arrive with the following letter. A longer pause marks a word boundary.
  const keys = suffix.match(/ *[^ ]/g)
  if (times.length !== keys.length + 1) throw new Error('Expected a focus time and one time per keystroke')
  const frames = [[times[0], initial]]
  keys.forEach((key, i) => frames.push([times[i + 1], frames[i][1] + key]))
  return frames
}

const headline = keystrokes('Ferry', ' to Senja', [0, 1320, 1520, 2080, 2260, 2450, 2680, 2850])
const lead = 'We sail at midnight.'
const line = keystrokes(
  '',
  'The sun never sets.',
  [5240, 5560, 5700, 5830, 6180, 6330, 6470, 6940, 7090, 7230, 7350, 7520, 7940, 8100, 8260, 8420, 8810],
)
const tag = keystrokes('', 'Summer issue', [10760, 11040, 11220, 11340, 11480, 11640, 11810, 12240, 12380, 12520, 12660, 12800])
const caret = '<tspan dx="1" font-weight="700" fill="#e5577a">|</tspan>'
function type(frames, saved, x, y, result = text(x, y, frames.at(-1)[1], 16)) {
  return sequence(...frames.map(([at, s]) => [at, text(x, y, s + caret, 16)]), [saved, result])
}
function mirror(frames, y, size, weight) {
  return sequence(...frames.map(([at, s]) => [at ? at + 110 : 0, text(584, y, s, size, weight)]))
}

function field(y, h, start, stop) {
  return box(212, y, 316, h, 'paper', 'edge') + during(start, stop, cut(210, y - 2, 320, h + 4, 'ink') + cut(212, y, 316, h, 'paper'))
}
function revision(y, before, from, saved) {
  const valid = (rev) => end(504, y, 'rev ' + rev) + icon('check', 514, y - 10, 'ok')
  return sequence([0, valid(before)], [from, end(526, y, 'Editing', 'pink')], [saved, rise(saved, valid(before + 1))])
}

function editor() {
  const toolbar =
    path('M217 237h306v2h2v2h2v32H213v-32h2v-2h2z', 'rail') +
    rect(213, 272, 314, 1, 'rule') +
    text(226, 260, 'Normal', 14, 540) +
    icon('down', 288, 252, 'quiet') +
    rect(318, 244, 1, 20, 'edge') +
    text(338, 260, 'B', 16, 760) +
    text(374, 260, 'I', 16, 560, 'ink', 'start', ' font-style="italic"') +
    icon('link', 406, 248) +
    icon('list', 444, 250) +
    icon('expand', 496, 248, 'quiet')
  const chip = box(222, 390, 144, 28, 'selected') + text(232, 409, tag.at(-1)[1], 14, 530) + icon('close', 344, 400, 'quiet')
  const released = end(504, 372, 'rev 1') + icon('check', 514, 362, 'ok')
  return (
    text(212, 94, 'Editor', 15, 630) +
    rect(212, 106, 44, 2, 'ink') +
    text(278, 94, 'JSON', 14, 520, 'quiet') +
    sequence(
      [0, box(414, 74, 78, 26, 'selected') + rect(426, 84, 6, 6, 'warn') + text(440, 92, 'Draft', 14, 560)],
      [published, icon('check', 396, 82, 'ok') + text(418, 92, 'Published', 14, 550, 'ok')],
    ) +
    icon('menu', 512, 86, 'quiet') +
    text(212, 138, 'Title', 15, 620) +
    revision(138, 3, headline[1][0], titleSaved) +
    field(150, 42, 0, titleSaved) +
    type(headline, titleSaved, 226, 177) +
    text(212, 224, 'Body', 15, 620) +
    label(262, 224, 'PortableDoc') +
    revision(224, 6, line[0][0], bodySaved) +
    field(236, 108, line[0][0], bodySaved) +
    toolbar +
    text(226, 300, lead, 16) +
    type(line, bodySaved, 226, 325) +
    text(212, 372, 'Release tag', 15, 620) +
    sequence([0, end(526, 372, 'Required', 'warn')], [tagSaved, rise(tagSaved, released)]) +
    field(382, 44, tag[0][0], tagSaved) +
    during(0, tag[0][0], text(226, 410, 'Add a tag', 15, 450, 'quiet')) +
    type(tag, tagSaved, 226, 410, rise(tagSaved, chip)) +
    icon('plus', 500, 398, 'quiet') +
    sequence(
      [0, rect(212, 460, 8, 8, 'warn') + text(230, 470, '2 of 3 fields valid', 14, 520, 'quiet')],
      [tagSaved, rise(tagSaved, icon('check', 212, 460, 'ok') + text(236, 470, 'All 3 fields valid', 14, 550, 'ok'))],
    ) +
    sequence(
      [0, end(528, 470, 'Draft saved')],
      [headline[1][0], end(528, 470, 'Saving…')],
      [titleSaved, end(528, 470, 'Draft saved')],
      [line[0][0], end(528, 470, 'Saving…')],
      [bodySaved, end(528, 470, 'Draft saved')],
      [tag[1][0], end(528, 470, 'Saving…')],
      [tagSaved, end(528, 470, 'Draft saved')],
      [published, end(528, 470, 'Up to date')],
    )
  )
}

// A two-pixel woodcut for the article cover. The sun hangs above the water
// throughout the crossing. Reflections break into short runs between the waves.
function crossing() {
  const sky = '#f7e9d5',
    haze = '#e5c9bc',
    sea = '#779b99',
    foam = '#fffae9'
  const rock = '#385957',
    deep = '#1d3739',
    ridge = '#9cae9f'
  let s = path('M4 0h228v2h2v2h2v116H0V4h2V2h2z', sky) + rect(0, 50, 236, 24, haze)
  const sun = [14, 22, 26, 30, 34, 34, 38, 38, 38, 38, 38, 38, 38, 34, 34, 30, 26, 22, 14]
  sun.forEach((w, i) => (s += rect(142 - (w - 2) / 2, 18 + i * 2, w, 2, rose)))
  s += path('M0 48h24v-4h20v-4h12v-2h20v2h10v4h14v4h10v4h12v4h16v4h28v-8h70v22H0z', ridge)
  s += path('M0 38h10v-4h10v-4h8v-4h8v4h4v4h6v4h8v6h10v4h8v6h10v4h16v4h12v4h14v6H0z', rock)
  s += path('M236 24h-12v6h-10v4h-6v6h-8v4h-10v4h-6v4h-8v6h-10v4h-10v4h-12v6h92z', rock)
  s += path('M0 48h12v4h16v6h10v4h12v4h14v4h18v4H0zM236 46h-12v4h-4v4h-8v6h-10v4h-8v4h-18v6h60z', deep)
  s += rect(0, 74, 236, 46, sea)
  for (const [x, y, w] of [
    [0, 74, 78],
    [10, 78, 36],
    [0, 82, 24],
    [218, 82, 18],
    [188, 78, 48],
    [174, 74, 62],
    [12, 104, 22],
    [38, 110, 24],
    [68, 100, 22],
    [186, 108, 12],
    [208, 100, 24],
    [6, 94, 10],
    [82, 116, 32],
  ]) {
    s += rect(x, y, w, 2, rock)
  }
  const flicker = (offset, content) =>
    track(
      content,
      [
        [0, 'transform:translateX(0px)'],
        [600, `transform:translateX(${offset}px)`],
        [1200, 'transform:translateX(0px)'],
      ],
      step,
      1800,
    )
  s += flicker(4, rect(124, 76, 34, 2, foam) + rect(126, 86, 30, 2, sky) + rect(138, 98, 20, 2, foam) + rect(122, 110, 24, 2, haze))
  s += flicker(-4, rect(138, 80, 10, 2, foam) + rect(134, 92, 20, 2, haze) + rect(130, 104, 12, 2, sky) + rect(142, 114, 18, 2, foam))
  // Two gulls, wing up / down. Stagger the downstroke.
  for (const [x, y, beat] of [
    [74, 16, 600],
    [94, 26, 1000],
  ]) {
    const up = pixels(x, y, ['##....##', '..#..#..', '...##...'], {'#': deep})
    const down = pixels(x, y + 2, ['..####..', '##....##'], {'#': deep})
    const wing = (drawing, a, b) =>
      track(
        drawing,
        [
          [0, 'opacity:' + a],
          [beat, 'opacity:' + b],
          [beat + 320, 'opacity:' + a],
        ],
        step,
        2600,
      )
    s += wing(up, 1, 0) + wing(down, 0, 1)
  }
  const boat = pixels(
    0,
    0,
    [
      '..............k.............',
      '..............krrr..........',
      '..............k.............',
      '.......kkk....k.............',
      '.......rrr..kkkkkkkkk.......',
      '.......kkk..wwwwwwwww.......',
      '.....wwwwwwwwkkwkkwkk.......',
      '....kkkkkkkkkkkkkkkkkkk.....',
      '....wwwwwwwwwwwwwwwwwww.....',
      '....wkkwkkwkkwkkwkkwkkw.....',
      '....wwwwwwwwwwwwwwwwwww..kkk',
      '..kkkkkkkkkkkkkkkkkkkkkkkkk.',
      '...kkkkkkkkkkkkkkkkkkkkkkk..',
      '....rrrrrrrrrrrrrrrrrrrr....',
      '.....kkkkkkkkkkkkkkkkkk.....',
    ],
    {k: '#162e34', w: foam, r: rose},
  )
  const wake =
    flicker(-2, rect(-12, 28, 20, 2, foam) + rect(46, 28, 12, 2, foam) + rect(-20, 32, 14, 2, sky)) +
    rect(10, 32, 36, 2, rock) +
    rect(18, 36, 12, 2, deep) +
    rect(36, 36, 6, 2, rock)
  const roll = track(
    boat,
    [
      [0, 'transform:translateY(0px)'],
      [1250, 'transform:translateY(-2px)'],
      [2080, 'transform:translateY(0px)'],
    ],
    step,
    3200,
  )
  s += track(
    group(32, 66, roll + wake),
    [
      [0, 'transform:translateX(0px)'],
      [loop, 'transform:translateX(118px)'],
    ],
    'steps(59,end)',
  )
  return '<g shape-rendering="crispEdges">' + s + '</g>'
}

function publish() {
  const button = (bg, fg) => box(680, 448, 122, 34, bg) + icon('upload', 698, 456, fg) + text(722, 470, 'Publish', 15, 610, fg)
  const spinner = track(
    pixels(0, -8, ['###.', '...#', '...#', '...#'], {'#': 'paper'}),
    [
      [0, 'transform:rotate(0deg)'],
      [720, 'transform:rotate(360deg)'],
    ],
    'steps(4,end)',
    720,
  )
  const done = icon('check', 580, 460, 'ok') + text(604, 470, 'rev 14 → 15 · Published', 16, 630, 'ok')
  const pointer = pixels(
    0,
    0,
    [
      'kk.......',
      'kwk......',
      'kwwk.....',
      'kwwwk....',
      'kwwwwk...',
      'kwwwwwk..',
      'kwwwwwwk.',
      'kwwwkkkkk',
      'kwkwk....',
      'kk.kwk...',
      '...kwk...',
      '....k....',
    ],
    {k: 'ink', w: 'paper'},
  )
  return (
    during(0, published, label(570, 470, 'rev 14')) +
    sequence(
      [0, button('selected', 'quiet')],
      [tagSaved, button('ink', 'paper')],
      [press, button('press', 'paper')],
      [publishing, box(660, 448, 142, 34, 'ink') + group(680, 464, spinner) + text(698, 470, 'Publishing…', 15, 600, 'paper')],
      [published, rise(published, done)],
    ) +
    during(
      15200,
      15900,
      track(
        pointer,
        [
          [0, 'transform:translate(792px,462px)'],
          [15200, 'transform:translate(792px,462px)'],
          [15480, 'transform:translate(780px,454px)'],
          [press, 'transform:translate(780px,454px)'],
          [15900, 'transform:translate(780px,456px)'],
        ],
        glide,
      ),
    )
  )
}

function preview() {
  const issue = sequence(
    [0, label(584, 272, 'FIELD NOTES')],
    [tagSaved + 110, rise(tagSaved + 110, label(584, 272, tag.at(-1)[1].toUpperCase(), 'pink'))],
  )
  return (
    icon('eye', 568, 82) +
    text(596, 94, 'Live preview', 16, 640) +
    icon('expand', 788, 82, 'quiet') +
    box(566, 120, 238, 306, 'paper', 'edge') +
    group(567, 121, crossing()) +
    issue +
    mirror(headline, 304, 22, 690) +
    text(584, 334, lead) +
    mirror(line, 356, 15, 450) +
    rect(584, 376, 202, 1, 'rule') +
    text(584, 406, 'Ingrid Dahl', 14, 590) +
    end(786, 406, 'Norway') +
    publish()
  )
}

const drawing = [
  cut(12, 14, 812, 480, 'shadow'),
  box(8, 8, 812, 480, 'paper', 'edge'),
  path('M9 61h181v426H13v-2h-2v-2H9zM551 61h268v422h-2v2h-2v2H551z', 'rail'),
  rect(190, 60, 1, 427, 'rule'),
  rect(550, 60, 1, 427, 'rule'),
  rect(9, 110, 810, 1, 'rule'),
  rect(9, 442, 810, 1, 'rule'),
  navbar(),
  structure(),
  editor(),
  preview(),
].join('\n')

function svg(mode) {
  const palette = mode === 'auto' ? colors('light') + `\n@media (prefers-color-scheme:dark){${colors('dark')}}` : colors(mode)
  return `<svg xmlns="http://www.w3.org/2000/svg" width="830" height="500" viewBox="0 0 830 500" role="img" aria-labelledby="title desc">
<title id="title">Barkpark Studio · Publishing Ferry to Senja</title>
<desc id="desc">An editor picks an article in the document tree, changes its title and PortableDoc body, and adds the required Summer issue tag. Each field checks out. The preview follows the edits as a ferry crosses the fjord at midnight. Publish takes the article from revision 14 to 15.</desc>
<!-- Generated by scripts/generate-hero.mjs. Geist and Geist Mono, The Geist Project Authors, SIL OFL 1.1. See scripts/hero/Geist-OFL.txt. -->
<style>
${font('Geist')}
${font('Geist Mono')}
${palette}
text{font-family:Geist,system-ui,sans-serif}
.mono{font-family:"Geist Mono",monospace}
${css.join('\n')}
@media (prefers-reduced-motion:reduce){*{animation:none!important}}
</style>
${drawing}
</svg>
`
}

const check = process.argv.includes('--check')
if (!check) mkdirSync(file('docs/images/brand/'), {recursive: true})
for (const mode of ['light', 'dark', 'auto']) {
  const name = mode === 'auto' ? 'docs/images/hero.svg' : `docs/images/brand/hero-${mode}.svg`
  const output = svg(mode)
  if (check) {
    if (readFileSync(file(name), 'utf8') !== output) {
      console.error(`${name} is stale. Run node scripts/generate-hero.mjs`)
      process.exitCode = 1
    }
  } else {
    writeFileSync(file(name), output)
    console.log(name)
  }
}
