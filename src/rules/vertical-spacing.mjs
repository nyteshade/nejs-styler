/**
 * Rule: `vertical-spacing`
 *
 * Adds a blank line between siblings inside a block when one or both
 * of them is a control-flow statement (`if` / `for` / `while` /
 * `do..while` / `try` / `switch`). Conditionals stacked back-to-back
 * with no breathing room are visually noisy:
 *
 *     if (!platform)
 *       throw new Error('platform required')
 *     if (!version)
 *       throw new Error('version required')
 *
 * becomes:
 *
 *     if (!platform)
 *       throw new Error('platform required')
 *
 *     if (!version)
 *       throw new Error('version required')
 *
 * Also applies between a control-flow statement and the variable
 * declaration or return that immediately follows it — those reads
 * benefit from the same separation.
 *
 * Existing blank lines are preserved. The rule only *adds* whitespace;
 * it never removes any.
 *
 * @typedef {import('../runner.mjs').RuleContext} RuleContext
 */

import { walk } from '../walk.mjs'

const CONTROL_FLOW_TYPES = new Set([
  'IfStatement',
  'ForStatement',
  'ForInStatement',
  'ForOfStatement',
  'WhileStatement',
  'DoWhileStatement',
  'TryStatement',
  'SwitchStatement',
])

const SPACE_WORTHY_NEIGHBORS = new Set([
  ...CONTROL_FLOW_TYPES,
  'VariableDeclaration',
  'ReturnStatement',
  'ThrowStatement',
  'ExpressionStatement',
])

/**
 * Return `true` when the two sibling statements deserve a blank line
 * between them.
 *
 * @param {object} prev
 * @param {object} next
 *
 * @returns {boolean}
 */
function needsBlankBetween(prev, next) {
  const a = CONTROL_FLOW_TYPES.has(prev.type)
  const b = CONTROL_FLOW_TYPES.has(next.type)

  if (!a && !b)
    return false
  // Only require the blank when the other side is also a "real"
  // statement (not e.g. a leading comment fragment, which we don't
  // see as a sibling anyway).
  return SPACE_WORTHY_NEIGHBORS.has(prev.type)
    && SPACE_WORTHY_NEIGHBORS.has(next.type)
}

/**
 * Apply the rule.
 *
 * @param {RuleContext} ctx
 *
 * @returns {number}
 */
export function apply(ctx) {
  const { ast, source, magic } = ctx
  let inserted = 0

  walk(ast, (node) => {
    let bodies

    if (node.type === 'Program' || node.type === 'BlockStatement')
      bodies = [node.body]
    else if (node.type === 'SwitchCase')
      bodies = [node.consequent]
    else
      return

    for (const body of bodies)
      for (let i = 0; i < body.length - 1; i += 1) {
        const prev = body[i]
        const next = body[i + 1]

        if (!needsBlankBetween(prev, next))
          continue

        // Count the number of newlines between prev.end and next.start
        // in the original source. We want at least two (one to end
        // prev's line, one for the blank gutter). If there's already
        // a blank line, do nothing.
        const between = source.slice(prev.end, next.start)
        const newlines = between.split('\n').length - 1

        if (newlines >= 2)
          continue

        // Find the first newline after prev.end. Insert an extra
        // newline immediately after it (so the blank gutter line
        // appears right where prev's trailing whitespace would be).
        const firstNl = source.indexOf('\n', prev.end)

        if (firstNl < 0 || firstNl >= next.start)
          continue

        magic.appendLeft(firstNl + 1, '\n')
        inserted += 1
      }
  })

  return inserted
}

export const rule = {
  name: 'vertical-spacing',
  description:
    'Insert a blank line between sibling statements when one or both '
    + 'is a control-flow statement (if/for/while/try/switch). Existing '
    + 'blank lines are preserved.',
  apply,
}
