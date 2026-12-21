// The smallest list has two to the power of this many entries.
const SMALLEST = 6
// So many lists of one kind and size wait for their next use.
const MOST_WAITING = 24

/**
 * Lends lists of numbers. An area computation needs many of them for a short
 * time. Giving them back lets the next one use them again, so the lists of
 * many small computations do not have to be cleaned up.
 */
export class GerberAreaMemory {
    static #waiting = new Map()

    /**
     * Lends a list. Its entries can have any value.
     * @template {Float64Array | Int32Array | Int8Array | Uint8Array} T
     * @param {new (size: number) => T} Kind Kind of the list.
     * @param {number} size Smallest number of entries.
     * @returns {T} List with at least as many entries.
     */
    static take(Kind, size) {
        const step = GerberAreaMemory.#step(size)
        const waiting = GerberAreaMemory.#waiting.get(Kind)?.[step]
        return waiting?.pop() ?? new Kind(2 ** step)
    }

    /**
     * Lends a list that starts with zeros.
     * @template {Float64Array | Int32Array | Int8Array | Uint8Array} T
     * @param {new (size: number) => T} Kind Kind of the list.
     * @param {number} size Number of entries to clear.
     * @returns {T} List with at least as many entries.
     */
    static takeCleared(Kind, size) {
        return GerberAreaMemory.take(Kind, size).fill(0, 0, size)
    }

    /**
     * Exchanges a full list for a larger one with the same entries.
     * @template {Float64Array | Int32Array | Int8Array | Uint8Array} T
     * @param {T} list Lent list. It must not be used any more.
     * @param {number} size Smallest number of entries.
     * @returns {T} Larger list.
     */
    static grow(list, size) {
        const larger = GerberAreaMemory.take(list.constructor, size)
        larger.set(list)
        GerberAreaMemory.give(list)
        return larger
    }

    /**
     * Takes lists back. They must not be used any more.
     * @param {...(Float64Array | Int32Array | Int8Array | Uint8Array)} lists Lent lists.
     * @returns {void}
     */
    static give(...lists) {
        for (const list of lists) {
            const Kind = list.constructor
            let kinds = GerberAreaMemory.#waiting.get(Kind)
            if (!kinds) {
                kinds = []
                GerberAreaMemory.#waiting.set(Kind, kinds)
            }
            const waiting = (kinds[GerberAreaMemory.#step(list.length)] ??= [])
            if (waiting.length < MOST_WAITING) waiting.push(list)
        }
    }

    /**
     * Lets go of all waiting lists.
     * @returns {void}
     */
    static clear() {
        GerberAreaMemory.#waiting.clear()
    }

    /**
     * Returns the size of the lists that are lent for a number of entries.
     * @param {number} size Number of entries.
     * @returns {number} Exponent of two.
     */
    static #step(size) {
        return size > 2 ** SMALLEST ? 32 - Math.clz32(size - 1) : SMALLEST
    }
}

Object.freeze(GerberAreaMemory.prototype)
Object.freeze(GerberAreaMemory)
