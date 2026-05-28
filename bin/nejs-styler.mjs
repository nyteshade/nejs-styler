#!/usr/bin/env node
/**
 * `nejs-styler` CLI.
 *
 * Subcommands:
 *   format <files...>   Rewrite files in place.
 *   check  <files...>   Exit 0 if clean; non-zero otherwise.
 *   diff   <files...>   Print a unified diff to stdout; never write.
 *   explain <rule>      Print a rule's documentation.
 *   list                List every registered rule.
 *
 * File arguments may be paths to `.mjs` / `.js` / `.cjs` files or
 * directories (recursive). The CLI loads `.nejs-styler.json` from
 * the nearest project root when present.
 *
 * @example
 *   nejs-styler format src/
 *   nejs-styler check src/ tests/
 *   nejs-styler diff src/foo.mjs | less
 *   nejs-styler explain braces
 */
import { readFile, writeFile, stat, readdir } from 'node:fs/promises'
import { join, dirname, resolve, extname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { format, check, diff, listRules, getRule } from '../src/index.mjs'

const EXT_WHITELIST = new Set(['.mjs', '.js', '.cjs'])

/**
 * Recursively collect every JS-family file under a path. When given
 * a file path directly, returns `[path]`.
 *
 * @param {string} target
 *
 * @returns {Promise<string[]>}
 */
async function collectFiles(target) {
  const abs = resolve(target)
  const s = await stat(abs)

  if (s.isFile())
    return EXT_WHITELIST.has(extname(abs)) ? [abs] : []

  if (!s.isDirectory())
    return []

  const out = []

  for (const entry of await readdir(abs, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name.startsWith('.'))
      continue

    const child = join(abs, entry.name)

    if (entry.isDirectory())
      out.push(...await collectFiles(child))
    else if (entry.isFile() && EXT_WHITELIST.has(extname(entry.name)))
      out.push(child)
  }

  return out
}

/**
 * Walk up from `start` looking for `.nejs-styler.json`. Returns the
 * parsed config (or an empty object) plus the discovered path (or
 * `null`).
 *
 * @param {string} start
 *
 * @returns {Promise<{ options: object, path: string|null }>}
 */
async function loadConfig(start) {
  let dir = resolve(start)

  while (true) {
    const candidate = join(dir, '.nejs-styler.json')

    try {
      const raw = await readFile(candidate, 'utf8')
      return { options: JSON.parse(raw), path: candidate }
    }
    catch {
      // continue upward
    }

    const parent = dirname(dir)

    if (parent === dir)
      return { options: {}, path: null }

    dir = parent
  }
}

/**
 * Print usage and exit.
 *
 * @param {number} code
 */
function usage(code = 0) {
  console.log(`nejs-styler — AST-safe JavaScript styler

Usage:
  nejs-styler format <files...>    Rewrite files in place
  nejs-styler check  <files...>    Exit non-zero if any file would change
  nejs-styler diff   <files...>    Print a unified diff; never write
  nejs-styler explain <rule>       Print a rule's docs
  nejs-styler list                 List every registered rule
  nejs-styler help                 Show this message

Files may be paths to .mjs/.js/.cjs files or directories (recursive).
Configuration is loaded from .nejs-styler.json at the project root
when present.`)
  process.exit(code)
}

/**
 * Entry point.
 */
async function main() {
  const [, , cmd, ...args] = process.argv

  if (!cmd || cmd === 'help' || cmd === '--help' || cmd === '-h')
    usage(0)

  if (cmd === 'list') {
    for (const r of listRules())
      console.log(`  ${r.name.padEnd(14)} ${r.description}`)

    return
  }

  if (cmd === 'explain') {
    const name = args[0]

    if (!name) {
      console.error('explain: rule name required')
      process.exit(2)
    }

    const r = getRule(name)

    if (!r) {
      console.error(`explain: no such rule '${name}'`)
      process.exit(2)
    }

    console.log(`${r.name}\n${'='.repeat(r.name.length)}\n\n${r.description}`)
    return
  }

  if (cmd !== 'format' && cmd !== 'check' && cmd !== 'diff') {
    console.error(`Unknown command: ${cmd}`)
    usage(2)
  }

  if (args.length === 0) {
    console.error(`${cmd}: at least one file or directory required`)
    process.exit(2)
  }

  // Expand to absolute paths.
  const files = (await Promise.all(args.map(collectFiles))).flat()

  if (files.length === 0) {
    console.error(`${cmd}: no .mjs/.js/.cjs files found`)
    process.exit(2)
  }

  const { options, path: configPath } = await loadConfig(process.cwd())

  if (configPath && cmd !== 'check')
    console.error(`# using config: ${configPath}`)

  /**
   * Repeatedly apply rules until the output stops changing. Some
   * rules (notably `braces`) only handle non-overlapping sites per
   * pass, so nested control-flow blocks need multiple iterations to
   * fully converge.
   *
   * @param {string} source
   *
   * @returns {{ output: string, results: import('../src/index.mjs').RuleResult[] }}
   */
  function formatToFixedPoint(source) {
    const MAX_PASSES = 8
    let current = source
    let lastResults = []

    for (let i = 0; i < MAX_PASSES; i += 1) {
      const result = format(current, options)
      lastResults = result.results

      if (!result.changed)
        break

      current = result.output
    }

    return { output: current, results: lastResults }
  }

  let changedCount = 0
  let errorCount = 0

  for (const file of files) {
    const source = await readFile(file, 'utf8')

    if (cmd === 'format') {
      const result = formatToFixedPoint(source)

      if (result.output !== source) {
        await writeFile(file, result.output, 'utf8')
        console.log(`formatted: ${file}`)
        changedCount += 1
      }

      for (const r of result.results)
        if (r.error) {
          console.error(`  ! ${r.rule}: ${r.error}`)
          errorCount += 1
        }
    }
    else if (cmd === 'check') {
      const result = formatToFixedPoint(source)

      if (result.output !== source) {
        console.log(`would change: ${file}`)
        changedCount += 1
      }
    }
    else if (cmd === 'diff') {
      const result = formatToFixedPoint(source)

      if (result.output !== source) {
        console.log(`--- ${file}`)
        console.log(`+++ ${file} (styled)`)
        // Use `diff()` on the original vs converged output by
        // running format once on the converged-target intermediate.
        // For now we just print both line-by-line per file (fine for
        // small files; CI consumers should run `check`).
        const aLines = source.split('\n')
        const bLines = result.output.split('\n')

        for (let i = 0; i < Math.max(aLines.length, bLines.length); i += 1)
          if (aLines[i] !== bLines[i]) {
            if (aLines[i] !== undefined)
              console.log(`-${aLines[i]}`)

            if (bLines[i] !== undefined)
              console.log(`+${bLines[i]}`)
          }

        changedCount += 1
      }
    }
  }

  if (cmd === 'check' && changedCount > 0)
    process.exit(1)

  if (errorCount > 0)
    process.exit(2)
}

main().catch((err) => {
  console.error('nejs-styler:', err.message)

  if (process.env.DEBUG)
    console.error(err.stack)

  process.exit(2)
})
