// seed-barkpark's modes as a plan, apart from the network so it can be tested: which
// steps run, and what the seed's files may do. `--schemas` writes schemas and nothing
// else, and `--verify` only reads. A missing file shows up as a difference.
import {seedWriteRefusal} from './seed-dataset.mjs'

/** @returns {{refuse?: string, schemas: boolean, reset: boolean, verify: boolean, assets: 'none' | 'find' | 'upload'}} */
export function seedPlan(argv, dataset) {
  const has = (flag) => argv.includes(flag)
  const schemas = has('--schemas')
  if (has('--verify') && !schemas) return {schemas: false, reset: false, verify: true, assets: 'find'}
  const refuse = seedWriteRefusal(dataset)
  if (refuse) return {refuse, schemas: false, reset: false, verify: false, assets: 'none'}
  if (schemas) return {schemas: true, reset: false, verify: false, assets: 'none'}
  return {schemas: !has('--data'), reset: true, verify: true, assets: 'upload'}
}

/**
 * `node run.mjs reset` (a lane's reset: schemas and data) only for an e2e lane dataset,
 * never production or anything shared, whatever the shell or .env says, and never with
 * a flag it doesn't pass on (--production, --help, a typo): a seed run ignores what it
 * doesn't know and resets anyway. Why it refuses, or undefined.
 */
export function laneResetRefusal(dataset, args = []) {
  const unknown = args.find((a) => !LANE_RESET_FLAGS.includes(a))
  if (unknown) return `reset takes only ${LANE_RESET_FLAGS.join(', ')}, not "${unknown}".`
  if (!/^e2e-[a-z0-9][a-z0-9-]*$/.test(dataset ?? '')) return `reset writes schemas and data, so it only takes an e2e lane dataset (BARKPARK_DATASET=e2e-<you>), not "${dataset}".`
}

/** What `run.mjs reset` passes on to seed-barkpark. Anything else (--help, --production, a typo) stops it. */
export const LANE_RESET_FLAGS = ['--no-history']
export const LANE_RESET_USAGE = 'Usage: BARKPARK_DATASET=e2e-<lane> node run.mjs reset [--no-history]\n  Resets that lane dataset to the fixtures: schemas and data (scripts/seed-barkpark.mjs).'

