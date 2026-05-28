/**
 * Rule: `oneline-if-split`
 *
 * Splits `if (cond) statement` written on a single line into two
 * lines: the test on its own line, the body indented underneath.
 *
 *     if (a !== undefined) console.log(a)
 *     if (b !== undefined) console.log(b)
 *
 * becomes:
 *
 *     if (a !== undefined)
 *       console.log(a)
 *
 *     if (b !== undefined)
 *       console.log(b)
 *
 * Pairs with `vertical-spacing` to produce the canonical layout for
 * back-to-back guards. Applies only when the `if` has no `else`
 * clause and no `{` braces — that is, the same shape the `braces`
 * rule produces on the way down.
 *
 * `for` and `while` get the same treatment.
 *
 * @typedef {import('../runner.mjs').RuleContext} RuleContext
 */

import { walk } from '../walk.mjs'

const SPLITTABLE_TYPES = new Set([
  'IfStatement',
  'ForStatement',
  'ForInStatement',
  'ForOfStatement',
  'WhileStatement',
])

/**
 * Decide whether the head and body of `node` sit on the same source
 * line and the body is a single (non-block) statement.
 *
 * @param {object} node
 * @param {string} source
 *
 * @returns {{ body: object, isOneLine: boolean }}
 */
function describe(node, source) {
  let body
  let head

  if (node.type === 'IfStatement') {
    // Don't split if there's an else — that case is already
    // multi-line and changing it would muddle the dangling-else.
    if (node.alternate)
      return { body: null, isOneLine: false }

    body = node.consequent
    head = node.test
  }
  else {
    body = node.body
    head = node.body
  }

  if (!body)
    return { body: null, isOneLine: false }

  if (body.type === 'BlockStatement')
    return { body: null, isOneLine: false }

  const sameLine = body.loc.start.line === node.loc.start.line
  void head
  void source
  return { body, isOneLine: sameLine }
}

/**
 * Apply the rule.
 *
 * @param {RuleContext} ctx
 *
 * @returns {number}
 */
export function apply(ctx) {
  const { ast, source, magic, globalOptions } = ctx
  const indent = globalOptions?.indent ?? 2
  let edits = 0

  walk(ast, (node) => {
    if (!SPLITTABLE_TYPES.has(node.type))
      return

    const { body, isOneLine } = describe(node, source)

    if (!body || !isOneLine)
      return

    // Find the character index between the head's `)` and the body's
    // first token. That's where we insert the newline + indent.
    // For `IfStatement`, the head ends at `node.test.end` plus the
    // closing `)`. Easier: find the body's `.start` and walk back
    // through whitespace to the prior non-space character.
    let insertAt = body.start

    while (insertAt > 0 && source[insertAt - 1] === ' ')
      insertAt -= 1

    // Compute the indent for the body: column of the keyword + one
    // indent step.
    let lineStart = source.lastIndexOf('\n', node.start) + 1
    const keywordCol = (source.slice(lineStart, node.start).match(/^ */) ?? [''])[0].length
    const bodyIndent = ' '.repeat(keywordCol + indent)

    // Replace the whitespace between `)` and body with `\n<indent>`.
    magic.overwrite(insertAt, body.start, `\n${bodyIndent}`)
    edits += 1
  })

  return edits
}

export const rule = {
  name: 'oneline-if-split',
  description:
    'Split `if (cond) statement` written on one line into two lines '
    + '(test on one line, body indented on the next). Same for '
    + 'single-line `for` and `while`. Skips if/else chains.',
  apply,
}
