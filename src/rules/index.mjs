/**
 * Rule registry. Rules run in the order listed below. Within
 * `runRules`, each rule sees the result of every preceding rule's
 * edits (because they all share the same `magic-string`), so order
 * matters when one rule's output is another rule's input.
 *
 * The current ordering:
 *   1. `jsdoc` — comment-only transforms. Safe to run first; never
 *      touches code.
 *   2. `semicolons` — strips trailing `;`. AST-driven, indifferent
 *      to whitespace.
 *   3. `braces` — strips redundant control-flow braces. Runs last
 *      because its dedent assumes the body's whitespace is final.
 *
 * Adding a rule: drop a `<name>.mjs` next to this file that exports
 * `{ name, description, apply(ctx) }` and append it to the array.
 */
import { rule as jsdoc } from './jsdoc.mjs'
import { rule as semicolons } from './semicolons.mjs'
import { rule as braces } from './braces.mjs'
import { rule as onelineIfSplit } from './oneline-if-split.mjs'
import { rule as verticalSpacing } from './vertical-spacing.mjs'

export const rules = [
  jsdoc,
  semicolons,
  braces,
  onelineIfSplit,
  verticalSpacing,
]
