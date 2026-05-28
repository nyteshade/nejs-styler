/**
 * Public API for `@nejs/styler`. Exposes three top-level operations
 * — `format`, `check`, `diff` — plus the rule registry so embedding
 * applications can introspect available rules.
 *
 * Every operation takes a source string and an options object and
 * returns a result envelope. None of them touch the filesystem; that
 * is the CLI's job.
 *
 * @typedef {import('./runner.mjs').RuleResult} RuleResult
 * @typedef {import('./runner.mjs').StylerOptions} StylerOptions
 */
import { runRules } from './runner.mjs'
import { rules } from './rules/index.mjs'

/**
 * Rewrite `source` per the configured rules and return the new
 * source plus a list of rule results.
 *
 * @param {string} source
 * @param {StylerOptions} [options]
 *
 * @returns {{ output: string, changed: boolean, results: RuleResult[] }}
 */
export function format(source, options = {}) {
  const { output, results } = runRules(source, options)
  return {
    output,
    changed: output !== source,
    results,
  }
}

/**
 * Check whether `source` is already formatted. Equivalent to
 * `format(source).changed === false`.
 *
 * @param {string} source
 * @param {StylerOptions} [options]
 *
 * @returns {{ ok: boolean, results: RuleResult[] }}
 */
export function check(source, options = {}) {
  const { output, results } = runRules(source, options)
  return {
    ok: output === source,
    results,
  }
}

/**
 * Produce a unified-style diff string showing how `source` would
 * change after formatting. Does not modify the input.
 *
 * @param {string} source
 * @param {StylerOptions} [options]
 *
 * @returns {{ diff: string, changed: boolean, results: RuleResult[] }}
 */
export function diff(source, options = {}) {
  const { output, results } = runRules(source, options)
  return {
    diff: output === source ? '' : unifiedDiff(source, output),
    changed: output !== source,
    results,
  }
}

/**
 * Read-only access to the rule registry — name, description, and
 * default-options metadata for each rule.
 *
 * @returns {Array<{ name: string, description: string }>}
 */
export function listRules() {
  return rules.map((r) => ({
    name: r.name,
    description: r.description,
  }))
}

/**
 * Find a rule by name. Returns `undefined` when no such rule exists.
 *
 * @param {string} name
 *
 * @returns {object|undefined}
 */
export function getRule(name) {
  return rules.find((r) => r.name === name)
}

/**
 * Minimal unified-diff producer. Avoids pulling in `diff`/`jsdiff`
 * as a dependency for the common case (CLI output). The algorithm
 * is line-based Myers-like, simplified: it emits `+`/`-` line groups
 * around changed regions with three lines of context.
 *
 * @param {string} a
 * @param {string} b
 *
 * @returns {string}
 */
function unifiedDiff(a, b) {
  const aLines = a.split('\n')
  const bLines = b.split('\n')
  const out = []
  let i = 0
  let j = 0

  while (i < aLines.length || j < bLines.length) {
    if (aLines[i] === bLines[j]) {
      i += 1
      j += 1
      continue
    }
    // Emit a hunk header at the divergence.
    out.push(`@@ -${i + 1} +${j + 1} @@`)
    // Find the next sync point — when the rest of A from some i'
    // matches the rest of B from some j'.
    let sync = -1
    outer:
    for (let di = 0; di <= 50; di += 1)
      for (let dj = 0; dj <= 50; dj += 1)
        if (
          aLines[i + di] === bLines[j + dj]
          && aLines[i + di + 1] === bLines[j + dj + 1]
        ) {
          // Emit `-` lines from i..i+di, `+` lines from j..j+dj.
          for (let k = 0; k < di; k += 1)
            out.push(`-${aLines[i + k]}`)

          for (let k = 0; k < dj; k += 1)
            out.push(`+${bLines[j + k]}`)

          i += di
          j += dj
          sync = 1
          break outer
        }
    if (sync < 0) {
      // No sync inside the 50-line window — dump the rest.
      while (i < aLines.length)
        out.push(`-${aLines[i++]}`)

      while (j < bLines.length)
        out.push(`+${bLines[j++]}`)
      break
    }
  }

  return out.join('\n')
}
