/**
 * A small recursive-descent walker for `acorn`/ESTree ASTs. Avoids
 * pulling in `estree-walker` as a dep; the surface we need is tiny.
 *
 * The walker visits every node in document order. The visitor
 * receives `(node, parent, key, index)` so it can make context-
 * aware decisions. Returning the symbol `STOP` from a visitor stops
 * descent into that node's children; returning the symbol `SKIP_ALL`
 * stops the entire walk.
 *
 * @typedef {import('acorn').Node} Node
 *
 * @typedef {(node: Node, parent: Node|null, key: string|null, index: number|null) => (void | symbol)} Visitor
 */

/**
 * Skip descent into the current node's children.
 *
 * @type {symbol}
 */
export const STOP = Symbol('walk.stop')

/**
 * Abort the entire walk.
 *
 * @type {symbol}
 */
export const SKIP_ALL = Symbol('walk.skipAll')

/**
 * Walk every node in the AST in document order.
 *
 * @param {Node} root
 * @param {Visitor} visit
 *
 * @returns {void}
 */
export function walk(root, visit) {
  let aborted = false

  /**
   * @param {Node} node
   * @param {Node|null} parent
   * @param {string|null} key
   * @param {number|null} index
   */
  function descend(node, parent, key, index) {
    if (aborted || !node || typeof node !== 'object' || !node.type)
      return

    const ret = visit(node, parent, key, index)

    if (ret === SKIP_ALL) { aborted = true; return }

    if (ret === STOP)
      return

    for (const [k, value] of Object.entries(node)) {
      if (k === 'loc' || k === 'range' || k === 'start' || k === 'end')
        continue

      if (value && typeof value === 'object')
        if (Array.isArray(value))
          for (let i = 0; i < value.length; i += 1) {
            descend(value[i], node, k, i)

            if (aborted)
              return
          }
        else if (value.type) {
          descend(value, node, k, null)

          if (aborted)
            return
        }
    }
  }

  descend(root, null, null, null)
}
