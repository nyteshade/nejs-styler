/**
 * Rule: `braces`
 *
 * Removes curly braces around control-flow bodies whose body is
 * exactly one statement, even when that statement spans many lines
 * on screen (e.g. a `return` whose argument is a multi-line object
 * literal). What matters is the count of statements, not the count
 * of lines.
 *
 * Applies to: `if`, `else`, `else if`, `for`, `for..in`, `for..of`,
 * `while`, `do..while`, `catch`, and `finally` bodies. Bodies with
 * 2+ statements keep their braces.
 *
 * The rule operates on `BlockStatement` nodes that are the direct
 * body of a control-flow parent. It rewrites by dedenting the body
 * one indent level and removing the surrounding `{ ... }`.
 *
 * @typedef {import('../runner.mjs').RuleContext} RuleContext
 */

import { walk } from '../walk.mjs'

/**
 * Parent node types whose body block is *allowed* to be a single
 * statement without braces. Notably absent: `CatchClause` and the
 * `finalizer` slot of `TryStatement` — both require braces by spec.
 */
const CONTROL_PARENTS = new Set([
  'IfStatement',
  'ForStatement',
  'ForInStatement',
  'ForOfStatement',
  'WhileStatement',
  'DoWhileStatement',
])

/**
 * Decide whether `node` is a BlockStatement that lives in a
 * brace-removable slot — the body of an `if`/`else`/`for`/`while`/
 * `do..while`/`catch`/`finally`.
 *
 * @param {object} node
 * @param {object} parent
 * @param {string} key
 *
 * @returns {boolean}
 */
function isControlFlowBody(node, parent, key) {
  if (node.type !== 'BlockStatement')
    return false

  if (!parent)
    return false

  if (!CONTROL_PARENTS.has(parent.type))
    return false
  // For `IfStatement`, only `consequent` and `alternate` count.
  if (parent.type === 'IfStatement')
    return key === 'consequent' || key === 'alternate'
  // All other control flows use `body`.
  return key === 'body'
}

/**
 * Compute the leading whitespace (column indent) for the line that
 * contains `pos`.
 *
 * @param {string} source
 * @param {number} pos
 *
 * @returns {string}
 */
function lineIndentAt(source, pos) {
  let start = pos

  while (start > 0 && source[start - 1] !== '\n')
    start -= 1

  let end = start

  while (end < source.length && (source[end] === ' ' || source[end] === '\t'))
    end += 1

  return source.slice(start, end)
}

/**
 * Detect whether `source[pos]` is the start of a line whose only
 * non-whitespace content is the closing brace at `bracePos`.
 *
 * @param {string} source
 * @param {number} bracePos The position of the closing `}`.
 *
 * @returns {boolean}
 */
function braceIsAloneOnLine(source, bracePos) {
  let i = bracePos - 1

  while (i >= 0 && source[i] !== '\n') {
    if (source[i] !== ' ' && source[i] !== '\t')
      return false

    i -= 1
  }

  return true
}

/**
 * Dedent every line of `text` by removing exactly `width` spaces
 * from its leading whitespace. Lines whose indent is less than
 * `width` are left as-is.
 *
 * @param {string} text
 * @param {number} width
 *
 * @returns {string}
 */
function dedent(text, width) {
  if (width <= 0)
    return text

  const re = new RegExp(`^ {${width}}`)
  return text
    .split('\n')
    .map((line) => line.replace(re, ''))
    .join('\n')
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
  const indentWidth = globalOptions?.indent ?? 2
  let removed = 0

  // Collect sites first. We rewrite innermost-first so each pass
  // makes progress without overlap, and we skip outer sites whose
  // span encloses an inner site we've already chosen to rewrite —
  // those get handled on the next pass.
  const sites = []
  walk(ast, (node, parent, key) => {
    if (!isControlFlowBody(node, parent, key))
      return

    if (node.body.length !== 1)
      return
    // Don't strip braces around a body whose single statement is
    // itself an `if` without `else` — JS's dangling-else rule makes
    // this risky:
    //   if (a) { if (b) c() } else d()
    // would become
    //   if (a)
    //     if (b) c()
    //   else d()
    // ...which now associates `else` with the inner `if`. Keep the
    // braces in that scenario.
    const only = node.body[0]

    if (
      only.type === 'IfStatement'
      && !only.alternate
      && parent.type === 'IfStatement'
      && key === 'consequent'
      && parent.alternate
    )
      return

    sites.push({ node, parent, key })
  })

  // Sort innermost-first by span length ascending (start position
  // ties broken low-first), then drop any site whose span strictly
  // encloses one we've already chosen. The skipped (outer) sites
  // get handled on the styler's next pass.
  sites.sort((a, b) => {
    const lenA = a.node.end - a.node.start
    const lenB = b.node.end - b.node.start
    return lenA - lenB || a.node.start - b.node.start
  })
  const chosen = []

  for (const site of sites) {
    const enclosesChosen = chosen.some((c) =>
      c.node.start > site.node.start && c.node.end < site.node.end)

    if (enclosesChosen)
      continue

    chosen.push(site)
  }

  for (const { node } of chosen) {
    const openBrace = node.start
    const closeBrace = node.end - 1

    if (source[openBrace] !== '{' || source[closeBrace] !== '}')
      continue

    const stmt = node.body[0]
    const braceIndent = lineIndentAt(source, openBrace).length
    const stmtIndent = lineIndentAt(source, stmt.start).length
    const expectedAfter = braceIndent + indentWidth

    // Extract the statement's full text including any leading
    // whitespace on its first line and its own multi-line continuation.
    let stmtStart = stmt.start
    let stmtEnd = stmt.end
    // Pull back to include the indentation on the statement's line.
    while (stmtStart > 0 && source[stmtStart - 1] !== '\n') {
      if (source[stmtStart - 1] !== ' ' && source[stmtStart - 1] !== '\t')
        break

      stmtStart -= 1
    }

    let stmtText = source.slice(stmtStart, stmtEnd)

    // If the inner statement carries a trailing semicolon, drop it so
    // the `semicolons` rule's prior `magic.remove(...)` isn't undone
    // by our `overwrite` here. The two rules run independently; this
    // is the smallest fix that keeps them order-insensitive.
    if (stmtText.endsWith(';')) {
      const STMT_TYPES_WITH_OPTIONAL_SEMI = new Set([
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
      ])

      if (STMT_TYPES_WITH_OPTIONAL_SEMI.has(stmt.type))
        stmtText = stmtText.slice(0, -1)
    }

    // Dedent the statement text so its body lines sit at expectedAfter.
    const dedentBy = stmtIndent > expectedAfter
      ? stmtIndent - expectedAfter
      : 0
    const dedented = dedent(stmtText, dedentBy)

    // Determine the span to remove from the original source: from
    // the opening brace through the closing brace, plus any trailing
    // newline if the closing brace sat on its own line.
    let removeFrom = openBrace
    // Strip the space immediately before the `{`, if any.
    while (removeFrom > 0 && source[removeFrom - 1] === ' ')
      removeFrom -= 1

    let removeTo = closeBrace + 1

    if (braceIsAloneOnLine(source, closeBrace) && source[removeTo] === '\n')
      removeTo += 1

    // Compose the replacement: a newline (to terminate the parent's
    // line where `{` used to be), the dedented body text, and a
    // trailing newline so the next statement sits on its own line.
    const replacement = '\n' + dedented + '\n'
    magic.overwrite(removeFrom, removeTo, replacement)
    removed += 1
  }

  return removed
}

export const rule = {
  name: 'braces',
  description:
    'Drop curly braces around control-flow bodies whose body is '
    + 'exactly one statement, even when that statement spans many '
    + 'lines (e.g. a multi-line return literal). Keeps braces around '
    + 'bodies with 2+ statements, and around dangling-else-prone sites.',
  apply,
}
