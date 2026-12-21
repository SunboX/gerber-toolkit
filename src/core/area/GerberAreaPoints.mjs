const FIRST_CAPACITY = 32

/**
 * Growing list of grid points that finds a point of the current group again.
 * Points are collected group by group, so the search only has to look through
 * a few of them.
 */
export class GerberAreaPoints {
    #slots = new Int32Array(FIRST_CAPACITY * 2)
    #groups = new Int32Array(FIRST_CAPACITY * 2)
    #group = 1
    #groupStart = 0

    /** @param {number} [capacity] Expected number of points. */
    constructor(capacity = FIRST_CAPACITY) {
        const size = Math.max(1, capacity)
        this.count = 0
        this.x = new Float64Array(size)
        this.y = new Float64Array(size)
    }

    /**
     * Starts a new group. Points of earlier groups keep their numbers, but are
     * not found any more.
     * @returns {number} Number of the first point in the new group.
     */
    startGroup() {
        this.#group += 1
        this.#groupStart = this.count
        return this.count
    }

    /**
     * Returns the number of a point and adds the point when it is new in the
     * group.
     * @param {number} x Point X.
     * @param {number} y Point Y.
     * @returns {number} Number of the point.
     */
    number(x, y) {
        let slot = this.#slot(x, y)
        if (this.#groups[slot] === this.#group) return this.#slots[slot]
        if ((this.count - this.#groupStart) * 2 >= this.#slots.length) {
            this.#growSlots()
            slot = this.#slot(x, y)
        }
        if (this.count === this.x.length) this.#growPoints()
        const added = this.count
        this.#groups[slot] = this.#group
        this.#slots[slot] = added
        this.x[added] = x
        this.y[added] = y
        this.count += 1
        return added
    }

    /**
     * Finds the slot of a point, or the free slot where it belongs.
     * @param {number} x Point X.
     * @param {number} y Point Y.
     * @returns {number} Slot.
     */
    #slot(x, y) {
        const last = this.#slots.length - 1
        const mixed = Math.imul(x | 0, 73856093) ^ Math.imul(y | 0, 19349663)
        let slot = (mixed ^ (mixed >>> 15)) & last
        while (this.#groups[slot] === this.#group) {
            const known = this.#slots[slot]
            if (this.x[known] === x && this.y[known] === y) return slot
            slot = (slot + 1) & last
        }
        return slot
    }

    /**
     * Doubles the slots and sorts the points of the group into them.
     * @returns {void}
     */
    #growSlots() {
        const size = this.#slots.length * 2
        this.#slots = new Int32Array(size)
        this.#groups = new Int32Array(size)
        for (let point = this.#groupStart; point < this.count; point += 1) {
            const slot = this.#slot(this.x[point], this.y[point])
            this.#groups[slot] = this.#group
            this.#slots[slot] = point
        }
    }

    /**
     * Doubles the room for points.
     * @returns {void}
     */
    #growPoints() {
        for (const key of ['x', 'y']) {
            const larger = new Float64Array(this.count * 2)
            larger.set(this[key])
            this[key] = larger
        }
    }
}

Object.freeze(GerberAreaPoints.prototype)
Object.freeze(GerberAreaPoints)
