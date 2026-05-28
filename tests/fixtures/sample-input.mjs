/**
 * Sample file demonstrating every transform the styler applies.
 *
 * @param {object} parts
 * @param {string} parts.platform    - 'ios' | 'android'.
 * @param {string} parts.version     - Semver string.
 * @returns {string}
 * @throws {Error}
 */
export function compose({ platform, version }) {
  if (!platform) {
    throw new Error('platform required');
  }
  if (!version) {
    return {
      ok: false,
      reason: 'version required',
    };
  }
  return `${platform}-${version}`;
}

export class Buffer {
  #items = [];
  #cap;

  /**
   * @param {object} options
   * @param {number} options.cap   - Max capacity.
   */
  constructor({ cap }) {
    if (cap <= 0) {
      throw new Error('cap must be > 0');
    }
    this.#cap = cap;
  }
}
