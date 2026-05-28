/**
 * Rule: `jsdoc`
 *
 * Normalizes JSDoc block-comment formatting:
 *   - Strips ` - ` (or `\t- `) between `@param`/`@property` name and
 *     description.
 *   - Collapses column-aligned whitespace padding between the type
 *     `{...}` and the name down to a single space.
 *   - Ensures a blank ` *` gutter line precedes the trailing tags
 *     `@returns` / `@throws` / `@template` / `@example` / `@see` /
 *     `@deprecated` when the immediately preceding line is itself a
 *     `@param` / `@property` continuation (so the input block and
 *     the output block are visually separated).
 *
 * Operates on block comments collected by `acorn`'s `onComment`
 * callback. Each comment's text is processed independently and its
 * replacement is written back via `magic-string`.
 *
 * @typedef {import('../runner.mjs').RuleContext} RuleContext
 */

import { Parser } from 'acorn'

const TRAILING_TAG = /^\s*\*\s+@(returns?|throws?|template|example|see|deprecated)\b/
const PARAM_OR_PROPERTY = /^\s*\*\s+@(param|property)\b/
const PARAM_LINE = /^(\s*\*\s+@(?:param|property)\s+\{[^}]+\})\s+(\S+)([ \t]+)(?:-\s+)?(.*)$/
const PARAM_LINE_NO_PADDING = /^(\s*\*\s+@(?:param|property)\s+\{[^}]+\})\s+(\S+)\s+-\s+(.*)$/
const PARAM_LINE_DEFAULT = /^(\s*\*\s+@(?:param|property)(?:\s+\{[^}]+\})?\s+\[[^\]]+\])\s+-\s+(.*)$/

/**
 * Re-parse the source ourselves to harvest block comments — `acorn`
 * exposes comments via the `onComment` option, but our shared parse
 * in `runner.mjs` doesn't pass it. We do a second targeted parse
 * just to collect comment ranges. Cheap relative to the rule's
 * benefit and keeps the parse coupling local to the rule.
 *
 * @param {string} source
 *
 * @returns {Array<{ type: 'Line'|'Block', value: string, start: number, end: number }>}
 */
function collectBlockComments(source) {
  const comments = []

  try {
    Parser.parse(source, {
      ecmaVersion: 2024,
      sourceType: 'module',
      ranges: true,
      onComment(isBlock, text, start, end) {
        if (isBlock)
          comments.push({ value: text, start, end })
      },
    })
  }
  catch {
    // Parser already validated in runner; ignore.
  }

  return comments
}

/**
 * Apply line-level fixups to a JSDoc block's text.
 *
 * @param {string} block Full block-comment text including `/*` and `*\/`.
 *
 * @returns {string}
 */
function fixupBlock(block) {
  const lines = block.split('\n')

  // Pass 1: line rewrites.
  for (let i = 0; i < lines.length; i += 1) {
    let line = lines[i]
    // ` - ` with default-bracket name: `@param {T} [x=foo] - desc`
    let m = PARAM_LINE_DEFAULT.exec(line)

    if (m) {
      lines[i] = `${m[1]} ${m[2]}`
      continue
    }
    // ` - ` with non-default name + multi-space padding: `@param {T}  name  - desc`
    m = PARAM_LINE_NO_PADDING.exec(line)

    if (m) {
      lines[i] = `${m[1]} ${m[2]} ${m[3]}`
      continue
    }
    // Multi-space padding between name and desc, no dash:
    //   `@param {T}  name     desc...`  →  `@param {T} name desc...`
    m = PARAM_LINE.exec(line)

    if (m && m[3].length > 1) {
      lines[i] = `${m[1]} ${m[2]} ${m[4]}`
      continue
    }
    // Multi-space padding between {type} and name (with single-space
    // between name and desc).
    const typeNamePad = /^(\s*\*\s+@(?:param|property|typedef)\s+\{[^}]+\}) {2,}(\S.*)$/.exec(line)

    if (typeNamePad) {
      lines[i] = `${typeNamePad[1]} ${typeNamePad[2]}`
      continue
    }
  }

  // Pass 2: insert blank gutter line before trailing tags when the
  // preceding line is a @param/@property (or its continuation) and
  // not already a blank gutter or a block opener.
  const out = []

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]

    if (TRAILING_TAG.test(line) && out.length > 0) {
      const prev = out[out.length - 1]
      const prevIsBlank = /^\s*\*\s*$/.test(prev)
      const prevIsBlockStart = /^\s*\/\*\*?/.test(prev)
      const prevIsAnotherTrailing = TRAILING_TAG.test(prev)
      const prevLooksLikeParamRegion =
        PARAM_OR_PROPERTY.test(prev)
        // Continuation of a param: starts with ` *   ` (indented
        // text following ` * `) but not another tag.
        || /^\s*\*\s{3,}\S/.test(prev)

      if (
        !prevIsBlank
        && !prevIsBlockStart
        && !prevIsAnotherTrailing
        && prevLooksLikeParamRegion
      ) {
        const indent = (prev.match(/^(\s*)\*/) ?? ['', ''])[1]
        out.push(`${indent}*`)
      }
    }

    out.push(line)
  }

  return out.join('\n')
}

/**
 * Apply the rule.
 *
 * @param {RuleContext} ctx
 *
 * @returns {number}
 */
export function apply(ctx) {
  const { source, magic } = ctx
  const blocks = collectBlockComments(source)
  let edits = 0

  for (const block of blocks) {
    // Reconstruct the block as `/*` + value + `*/`. `acorn` strips
    // the delimiters from `value`, but the magic-string range covers
    // them. We want to rewrite per-line; easiest is to work with the
    // exact slice from the source.
    const text = source.slice(block.start, block.end)

    if (!text.startsWith('/**'))
      continue // Not a JSDoc block.

    const next = fixupBlock(text)

    if (next !== text) {
      magic.overwrite(block.start, block.end, next)
      edits += 1
    }
  }

  return edits
}

export const rule = {
  name: 'jsdoc',
  description:
    'Normalize JSDoc: strip the `- ` separator between @param name '
    + 'and description, collapse column-aligned padding to one space, '
    + 'and insert a blank gutter line before @returns/@throws/@example.',
  apply,
}
