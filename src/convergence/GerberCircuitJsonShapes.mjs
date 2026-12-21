/** Compares native shapes by everything that decides what they look like. */
export class GerberCircuitJsonShapes {
    /**
     * Tells whether two values describe the same shapes. Attributes tell what
     * a shape means and do not count.
     * @param {unknown} value One primitive, list, or number.
     * @param {unknown} other Other one.
     * @returns {boolean} Whether nothing differs.
     */
    static areSame(value, other) {
        if (Object.is(value, other)) return true
        if (
            typeof value !== 'object' ||
            typeof other !== 'object' ||
            !value ||
            !other ||
            Array.isArray(value) !== Array.isArray(other)
        ) {
            return false
        }
        const keys = Object.keys(value)
        if (keys.length !== Object.keys(other).length) return false
        for (const key of keys) {
            if (!Object.hasOwn(other, key)) return false
            if (
                key !== 'attributes' &&
                !GerberCircuitJsonShapes.areSame(value[key], other[key])
            ) {
                return false
            }
        }
        return true
    }
}

Object.freeze(GerberCircuitJsonShapes.prototype)
Object.freeze(GerberCircuitJsonShapes)
