/**
 * Behavior pins for the `@nejs/styler` rule set. Each test feeds a
 * known input through `format()` and asserts the converged output
 * exactly. The converged output is what the styler reaches after
 * running rules to a fixed point.
 */
import { describe, it, expect } from 'vitest'
import { format } from '../src/index.mjs'

/**
 * Run the styler until the output stops changing (matches the CLI's
 * `formatToFixedPoint` helper) and return the final source.
 *
 * @param {string} source
 *
 * @returns {string}
 */
function converge(source) {
  let current = source

  for (let i = 0; i < 8; i += 1) {
    const result = format(current)

    if (!result.changed)
      break

    current = result.output
  }

  return current
}

describe('semicolons', () => {
  it('strips trailing statement semicolons but keeps class fields', () => {
    const input = `class A {
  #x = 1;
  #y;
  m() {
    const z = 2;
    return z;
  }
}
`
    expect(converge(input)).toBe(`class A {
  #x = 1;
  #y;
  m() {
    const z = 2
    return z
  }
}
`)
  })

  it('keeps semicolons separating multiple statements on a line', () => {
    const input = `function f() {
  a(); b(); c();
}
`
    const out = converge(input)
    expect(out).toContain('a(); b(); c()')
  })
})

describe('braces', () => {
  it('drops braces around a single-statement body', () => {
    const input = `if (x) {
  y()
}
`
    expect(converge(input)).toBe(`if (x)
  y()
`)
  })

  it('drops braces around a multi-line single-statement return', () => {
    const input = `function f(catalog) {
  if (!catalog) {
    return {
      found: false,
      reason: 'nope',
    }
  }
  return catalog
}
`
    expect(converge(input)).toBe(`function f(catalog) {
  if (!catalog)
    return {
      found: false,
      reason: 'nope',
    }

  return catalog
}
`)
  })

  it('keeps braces around two-statement bodies', () => {
    const input = `if (x) {
  a()
  b()
}
`
    expect(converge(input)).toBe(`if (x) {
  a()
  b()
}
`)
  })

  it('keeps braces around catch and finally', () => {
    const input = `try {
  a()
}
catch (err) {
  return null
}
finally {
  cleanup()
}
`
    // catch and finally bodies must keep braces even when single-statement.
    expect(converge(input)).toBe(input)
  })
})

describe('jsdoc', () => {
  it('strips ` - ` between @param name and description', () => {
    const input = `/**
 * @param {string} name - The name.
 */
function f(name) { return name }
`
    expect(converge(input)).toContain('@param {string} name The name.')
  })

  it('inserts a blank gutter line before @returns', () => {
    const input = `/**
 * Do a thing.
 *
 * @param {string} x The input.
 * @returns {string}
 */
function f(x) { return x }
`
    expect(converge(input)).toContain('@param {string} x The input.\n *\n * @returns {string}')
  })
})

describe('vertical-spacing', () => {
  it('inserts a blank line between back-to-back conditionals', () => {
    const input = `function f(a, b) {
  if (!a) return null
  if (!b) return null
  return a + b
}
`
    expect(converge(input)).toContain('if (!a)\n    return null\n\n  if (!b)')
  })
})

describe('oneline-if-split', () => {
  it('splits `if (cond) statement` onto two lines', () => {
    const input = `function f(a) {
  if (a) console.log(a)
}
`
    expect(converge(input)).toContain('if (a)\n    console.log(a)')
  })
})

describe('parser safety', () => {
  it('returns the input unchanged on parse failure', () => {
    const broken = 'function f( {'
    const result = format(broken)
    expect(result.output).toBe(broken)
    expect(result.results[0]?.error).toMatch(/parse failure/)
  })
})
