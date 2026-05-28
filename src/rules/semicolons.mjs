/**
 * Rule: `semicolons`
 *
 * Strips trailing statement-terminator semicolons. Preserves:
 *   - semicolons on class field declarations (`PropertyDefinition`
 *     nodes — they need the terminator to disambiguate from the next
 *     class member),
 *   - the inner two semicolons of a `for (init; test; update)` header,
 *   - the semicolons between multiple statements on a single line
 *     (those carry meaning, not ceremony).
 *
 * The rule walks the AST and decides per-statement; it never edits
 * source positions that aren't inside a recognized semicolon site.
 *
 * @typedef {import('../runner.mjs').RuleContext} RuleContext
 */

import { walk } from '../walk.mjs'

const NODE_TYPES_WITH_TRAILING_SEMI = new Set([
  'ExpressionStatement',
  'ReturnStatement',
  'ThrowStatement',
  'BreakStatement',
  'ContinueStatement',
  'DebuggerStatement',
  'VariableDeclaration',
  'ImportDeclaration',
  'ExportNamedDeclaration',
  'ExportDefaultDeclaration',
  'ExportAllDeclaration',
  'EmptyStatement',
])

/**
 * Check whether `code[index]` is a `;` that should be considered
 * a statement-terminator for `node`.
 *
 * @param {string} code
 * @param {number} index
 *
 * @returns {boolean}
 */
function isSemicolonAt(code, index) {
  return code[index] === ';'
}

/**
 * Decide whether a statement node sits as one of multiple
 * semicolon-separated statements on its own source line. If so, the
 * trailing `;` between it and the next statement is structural and
 * we leave it alone — but the *last* one on the line is still
 * optional.
 *
 * @param {object} node
 * @param {object} parent
 *
 * @returns {boolean}
 */
function isMidLineMultiStatement(node, parent) {
  if (!parent || !parent.body)
    return false

  if (!Array.isArray(parent.body))
    return false

  const i = parent.body.indexOf(node)

  if (i < 0)
    return false

  const next = parent.body[i + 1]

  if (!next)
    return false

  return next.loc.start.line === node.loc.end.line
}

/**
 * Apply the rule.
 *
 * @param {RuleContext} ctx
 *
 * @returns {number} Number of semicolons removed.
 */
export function apply(ctx) {
  const { ast, source, magic } = ctx
  let removed = 0

  walk(ast, (node, parent) => {
    if (node.type === 'PropertyDefinition')
      return

    if (!NODE_TYPES_WITH_TRAILING_SEMI.has(node.type))
      return

    // The `;`, if present, is at node.end - 1 (acorn includes the
    // trailing semicolon in `node.end` for these node types).
    const semiIdx = node.end - 1

    if (!isSemicolonAt(source, semiIdx))
      return

    // If this statement is followed on the same line by another
    // statement, this `;` separates them — keep it.
    if (isMidLineMultiStatement(node, parent))
      return

    // Skip the EmptyStatement case — that *is* a bare `;`.
    if (node.type === 'EmptyStatement')
      return

    magic.remove(semiIdx, semiIdx + 1)
    removed += 1
  })

  return removed
}

export const rule = {
  name: 'semicolons',
  description:
    'Strip trailing statement semicolons. Keeps class-field '
    + 'declarations, for-loop headers, and inter-statement separators '
    + 'on the same line.',
  apply,
}
