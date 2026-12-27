// Test support for the scripts that push with the deploy key (docs/decisions/0010-deploy-key-one-helper.md):
// a PATH of shims only. Every external command a script starts must be one of these (any other is "not
// found" and fails the run), and each shim logs its name if the key's text is anywhere in its env.
import {execFileSync} from 'node:child_process'
import {chmodSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync} from 'node:fs'
import {join} from 'node:path'

/** Every external command the two scripts, the helper, git's own children and the test hooks start. */
export const COMMANDS = ['awk', 'basename', 'bash', 'cat', 'chmod', 'cut', 'dirname', 'env', 'grep', 'head', 'jq', 'ls', 'mkdir', 'python3', 'rm', 'sed', 'sh', 'sleep', 'ssh', 'touch', 'tr', 'wc']

// rm by its own path: the first rm in PATH may be a wrapper (a guard) that looks for the next rm in PATH,
// which under these shims is the shim itself.
const real = (name) => name === 'rm' ? '/bin/rm' : execFileSync('sh', ['-c', `command -v ${name}`], {encoding: 'utf8'}).trim()
const REAL = Object.fromEntries(COMMANDS.map((name) => [name, real(name)]))

/** How deep one command may be started inside itself: a script in a hook in a script is a few. */
export const SHIM_DEPTH = 10

/** The real bash, to start a script with: a shim would rightly see the key in the script's own env. */
export const BASH = REAL.bash

/**
 * Shims for COMMANDS in `dir`, each checking its own env for `key`. Returns the shim folder, `check(name)`
 * (the same check as a shell line, for a test's own wrapper or stub) and `seen(log)`, which returns (and
 * clears) the commands that saw the key. It takes the log away under a name of its own first, so a line a
 * shim writes while it reads lands in a new log, read next time: never lost (task-74d8a6ca97532c2d). Runs that overlap each need their own log: a shared log names one
 * run's leak under whichever run reads it first, or loses it between a read and a clear.
 * By default the log is the folder's own, so each run needs its own folder. With `logFrom` (an env name)
 * one folder serves every run: a shim logs to the file that env var names, each run setting its own, and
 * `seen(that file)` reads it. A child whose env lost the name logs to the folder's own log, `fallback`,
 * which a test reads too: a leak is never lost. (A new executable is slow to start the first time on macOS,
 * so a test with many runs writes its shims once.)
 */
export function keyShims(dir, key, {logFrom} = {}) {
  mkdirSync(dir, {recursive: true})
  const fallback = join(dir, '..', `${dir.split('/').pop()}-seen.log`)
  const log = logFrom ? `\${${logFrom}:-${fallback}}` : fallback
  // `export -p` is the shell's own list of its env (a builtin, in a subshell: the check runs no other program).
  const check = (name) => `case "$(export -p)" in *'${key}'*) echo "${name}" >> "${log}" ;; esac`
  for (const name of COMMANDS) {
    // Any other wrapper of that kind ends here: a shim started inside itself more than SHIM_DEPTH times fails.
    const depth = `SHIM_DEPTH_${name}`
    const stop = `[ "\${${depth}:-0}" -lt ${SHIM_DEPTH} ] || { echo "${name}: this shim starts itself (${REAL[name]} looks for ${name} in PATH)" >&2; exit 126; }`
    writeFileSync(join(dir, name), `#!/bin/sh\n${check(name)}\n${stop}\nexport ${depth}=$((\${${depth}:-0} + 1))\nexec "${REAL[name]}" "$@"\n`)
    chmodSync(join(dir, name), 0o755)
  }
  let taken = 0
  /** `between` (tests only) runs after the read, before the copy read is removed. */
  const seen = (file = fallback, between) => {
    const held = `${file}.${process.pid}.${++taken}`
    try {
      renameSync(file, held)
    } catch (e) {
      if (e.code === 'ENOENT') return []
      throw e
    }
    const out = readFileSync(held, 'utf8').trim().split('\n')
    between?.()
    rmSync(held, {force: true})
    return out
  }
  return {dir, check, seen, fallback}
}

/**
 * The lines of a keyed script's raw bytes before the one that sources scripts/lib/deploy-push.sh that are not
 * on the short list of what may stand there. Until that line DEPLOY_KEY is still in the env, so nothing may
 * start a process. Every byte there is printable ASCII (0x20-0x7E), a tab or a line feed, and each line is:
 * spaces and tabs, then a comment or nothing; `set -euo pipefail` as spelled; or an assignment to a lowercase
 * name (so never PATH, PS4, IFS or BASH_ENV) of a literal, single-quoted or of [A-Za-z0-9_./:-] alone. No line
 * may end in a backslash, which would join the next line to it. Lines are named as UTF-8 text.
 */
export function beforeTheHelper(bytes) {
  const lines = []
  for (let from = 0; from <= bytes.length; ) {
    const end = bytes.indexOf(0x0a, from)
    lines.push(bytes.subarray(from, end < 0 ? bytes.length : end))
    from = end < 0 ? bytes.length + 1 : end + 1
  }
  const at = lines.findIndex((l) => l.toString('latin1') === '. "${BASH_SOURCE[0]%/*}/lib/deploy-push.sh"')
  if (at < 0) return ['no line sources lib/deploy-push.sh']
  const allowed = (raw) => {
    if (raw.some((b) => b !== 0x09 && (b < 0x20 || b > 0x7e))) return false
    const l = raw.toString('latin1')
    return !l.endsWith('\\') && (/^[ \t]*(#.*)?$/.test(l) || l === 'set -euo pipefail' || /^[a-z_][a-z0-9_]*=('[^']*'|[A-Za-z0-9_./:-]*)$/.test(l))
  }
  return lines.slice(0, at).filter((l) => !allowed(l)).map((l) => l.toString('utf8'))
}

/** A script's raw bytes with `added` (and a line feed) after its `set -euo pipefail` line. */
export function withLine(bytes, added) {
  const at = bytes.indexOf('set -euo pipefail\n') + 'set -euo pipefail\n'.length
  return Buffer.concat([bytes.subarray(0, at), Buffer.from(`${added}\n`), bytes.subarray(at)])
}

/** Lines a test adds after `set -euo pipefail` that beforeTheHelper must name: [added, named (default: added)]. */
export const PRELUDE_BREAKS = [
  ...['x=$(/bin/date)', 'x=$(command -p date)', 'x=`date`', 'x="$(date)"', 'date', 'x=1 date', 'read -r x < <(date)', 'x=1; date', 'x=$(<f)'].map((l) => [l]),
  ['x=\\\n# date', 'x=\\'],
  ["PS4='$(date)'\nset -x"],
  ["y='a[$(date)]'\nx=${!y}", 'x=${!y}'],
  ['PATH=/tmp'],
  ['set -a'],
  ['set -e'],
  ['x="$RUNNER_TEMP/a"'],
  ['x=${y:-a}'],
  // bash's blanks are a space and a tab only: each of these runs as a command. And no byte but printable ASCII.
  ...['\r', '\u00a0# date', '\u2003# date', '\ufeff# x', '\v# date', '\f', '\u00e7=a'].map((l) => [l]),
]
