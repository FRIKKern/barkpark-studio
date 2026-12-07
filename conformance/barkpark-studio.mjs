import {createRequire} from 'node:module'
import {fileURLToPath, pathToFileURL} from 'node:url'

import {MISSING, conform, counts, diffShapes, modeFromEnv, settle, shapeOf} from './pack/conformance.mjs'
import {readFileSync, writeFileSync} from 'node:fs'
import {rowsMoved} from '../scripts/lib/pack.mjs'

const require = createRequire(new URL('../app/package.json', import.meta.url))
const load = (specifier) => import(pathToFileURL(require.resolve(specifier)).href)
const {Window} = await load('happy-dom')
const {renderPortableDocument} = await load('@portable-doc/react')
const {fieldBlocks} = await load('@portable-doc/react/field-blocks')
const {embedBlocks} = await load('@portable-doc/react/embed')
const options = {blocks: {...fieldBlocks, ...embedBlocks()}}

const PACK = fileURLToPath(new URL('./pack/goldens', import.meta.url))
const REPORT = fileURLToPath(new URL('./barkpark-studio.json', import.meta.url))

function nodesOf(html) {
  const document = new Window().document
  document.body.innerHTML = html
  return document.body.childNodes
}

function judge(golden) {
  const actual = nodesOf(renderPortableDocument([golden.input], options))
  if (actual.length === 1 && actual[0].classList?.contains('bp-unknown-block')) return MISSING
  return diffShapes(shapeOf(actual), shapeOf(nodesOf(golden.expectedHtml)))
}

async function main() {
  try {
    const report = await conform({
      renderer: 'barkpark-studio',
      compare: 'dom',
      judge,
      pack: process.env.CONFORMANCE_PACK || PACK,
    })
    // CONFORMANCE_RESTAMP=1 (scripts/pack-sync.mjs, after a new pack): the report takes the new
    // pack's stamp only when no row moved; otherwise it stays, and the check below fails.
    if (process.env.CONFORMANCE_RESTAMP === '1') {
      const moved = rowsMoved(JSON.parse(readFileSync(REPORT, 'utf8')), report)
      if (moved.length === 0) writeFileSync(REPORT, JSON.stringify(report, null, 2) + '\n')
      for (const line of moved) console.log(`moved: ${line}`)
    }
    const problems = settle(report, {...modeFromEnv(), path: REPORT})
    const result = counts(report)
    console.log(
      `barkpark-studio: ${result.pass} pass, ${result.fail} fail, ${result.missing} missing, ${result.unchecked} unchecked of ${report.rows.length}`,
    )
    for (const problem of problems) console.error(problem)
    process.exitCode = problems.length ? 1 : 0
  } catch (error) {
    console.error(`barkpark-studio: ${error instanceof Error ? error.message : error}`)
    process.exitCode = 1
  }
}

void main()
