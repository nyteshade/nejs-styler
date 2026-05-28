/**
 * Rule runner. Parses the source with `acorn`, walks every registered
 * rule, lets each rule queue edits through `magic-string`, and emits
 * the final transformed source plus a per-rule result list.
 *
 * Rules are applied in registration order. A rule may inspect the
 * AST and the original source text and queue arbitrary `magic-string`
 * mutations. After all rules run, the magic-string's `toString()` is
 * the output.
 *
 * If any rule throws, the runner records the error and skips that
 * rule's contribution — the others continue.
 *
 * @typedef {import('acorn').Node} Node
 *
 * @typedef {object} StylerOptions
 * @property {Record<string, unknown>} [rules] Per-rule option
 *   overrides keyed by rule name. A value of `'off'` disables the rule.
 * @property {number} [indent=2] Spaces per indent
 *   level. Used by rules that need to reflow indentation.
 * @property {number} [lineWidth=80] Soft line-width
 *   target. Rules that wrap respect this; rules that count
 *   statements do not.
 * @property {'module'|'script'} [sourceType='module']
 * @property {number} [ecmaVersion=2024]
 *
 * @typedef {object} RuleResult
 * @property {string} rule
 * @property {number} edits
 * @property {boolean} skipped
 * @property {string} [error]
 *
 * @typedef {object} RuleContext
 * @property {Node} ast
 * @property {string} source
 * @property {import('magic-string').default} magic
 * @property {object} options
 */

import { Parser } from 'acorn'
import MagicString from 'magic-string'
import { rules } from './rules/index.mjs'

const DEFAULT_OPTIONS = {
  indent: 2,
  lineWidth: 80,
  sourceType: 'module',
  ecmaVersion: 2024,
  rules: {},
}

/**
 * Parse source code into an `acorn` AST with location info attached.
 *
 * @param {string} source
 * @param {StylerOptions} options
 *
 * @returns {Node}
 *
 * @throws {SyntaxError} When the source cannot be parsed.
 */
function parse(source, options) {
  return Parser.parse(source, {
    ecmaVersion: options.ecmaVersion,
    sourceType: options.sourceType,
    locations: true,
    ranges: true,
    allowAwaitOutsideFunction: true,
    allowReturnOutsideFunction: false,
    allowHashBang: true,
  })
}

/**
 * Merge user options on top of the defaults.
 *
 * @param {StylerOptions} options
 *
 * @returns {StylerOptions}
 */
function mergeOptions(options) {
  return {
    ...DEFAULT_OPTIONS,
    ...options,
    rules: { ...DEFAULT_OPTIONS.rules, ...(options.rules ?? {}) },
  }
}

/**
 * Run every registered rule against the source and return the
 * transformed result.
 *
 * @param {string} source
 * @param {StylerOptions} options
 *
 * @returns {{ output: string, results: RuleResult[] }}
 */
export function runRules(source, options) {
  const opts = mergeOptions(options)
  let ast

  try {
    ast = parse(source, opts)
  }
  catch (err) {
    return {
      output: source,
      results: [{
        rule: '<parser>',
        edits: 0,
        skipped: true,
        error: `parse failure: ${err.message}`,
      }],
    }
  }

  const magic = new MagicString(source)
  const results = []

  for (const rule of rules) {
    const ruleOpts = opts.rules[rule.name]

    if (ruleOpts === 'off') {
      results.push({ rule: rule.name, edits: 0, skipped: true })
      continue
    }

    const ctx = {
      ast,
      source,
      magic,
      options: typeof ruleOpts === 'object' && ruleOpts !== null
        ? ruleOpts
        : {},
      globalOptions: opts,
    }
    let edits = 0

    try {
      edits = rule.apply(ctx) ?? 0
    }
    catch (err) {
      results.push({
        rule: rule.name,
        edits: 0,
        skipped: true,
        error: err.message,
      })
      continue
    }

    results.push({ rule: rule.name, edits, skipped: false })
  }

  return { output: magic.toString(), results }
}
