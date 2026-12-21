import { GerberAreaMemory } from './GerberAreaMemory.mjs'

const FIRST_CAPACITY = 32
// So few points are sorted by insertion.
const SMALL_COLUMN = 40
// Points that are out of order over a longer distance than this are sorted by
// comparing pairs.
const MOST_MOVES = 64
// A digit of a sorted distance has at most this many bits.
const DIGIT_BITS = 11
// Longer distances do not fit the whole numbers the digits are taken from.
const DISTANCE_LIMIT = 2 ** 31

/**
 * Growing list of grid points that finds a point of the current group again.
 * Points are collected group by group, so the search only has to look through
 * a few of them.
 */
export class GerberAreaPoints {
    #slots = GerberAreaMemory.take(Int32Array, FIRST_CAPACITY * 2)
    #groups = GerberAreaMemory.takeCleared(Int32Array, this.#slots.length)
    #group = 1
    #groupStart = 0

    /** @param {number} [capacity] Expected number of points. */
    constructor(capacity = FIRST_CAPACITY) {
        this.count = 0
        this.x = GerberAreaMemory.take(Float64Array, capacity)
        this.y = GerberAreaMemory.take(Float64Array, capacity)
    }

    /**
     * Gives all lists back.
     * @returns {void}
     */
    release() {
        GerberAreaMemory.give(this.x, this.y, this.#slots, this.#groups)
        this.x = this.y = this.#slots = this.#groups = null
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
     * Sorts all points from left to right and from bottom to top.
     * @param {number[]} columns First point of every column. All points of a column lie left of the points in the next one.
     * @returns {{ rank: Int32Array, x: Float64Array, y: Float64Array }} Place of every point and the sorted coordinates.
     */
    sort(columns) {
        const { count } = this
        const order = GerberAreaMemory.take(Int32Array, count)
        for (let point = 0; point < count; point += 1) order[point] = point
        const room = {
            counts: GerberAreaMemory.take(Int32Array, 1 << DIGIT_BITS),
            copy: GerberAreaMemory.take(Int32Array, SMALL_COLUMN)
        }
        for (let column = 0; column < columns.length; column += 1) {
            const isLast = column + 1 === columns.length
            const end = isLast ? count : columns[column + 1]
            this.#sortColumn(order, columns[column], end, room)
        }
        GerberAreaMemory.give(room.counts, room.copy)
        const rank = GerberAreaMemory.take(Int32Array, count)
        const x = GerberAreaMemory.take(Float64Array, count)
        const y = GerberAreaMemory.take(Float64Array, count)
        for (let place = 0; place < count; place += 1) {
            const point = order[place]
            rank[point] = place
            x[place] = this.x[point]
            y[place] = this.y[point]
        }
        GerberAreaMemory.give(order)
        return { rank, x, y }
    }

    /**
     * Sorts the points of one column.
     * @param {Int32Array} order Point numbers.
     * @param {number} begin First list position.
     * @param {number} end List position after the last point.
     * @param {{ counts: Int32Array, copy: Int32Array }} room Lists for sorting.
     * @returns {void}
     */
    #sortColumn(order, begin, end, room) {
        // Afterwards only points with the same X can be out of order.
        if (end - begin > SMALL_COLUMN) this.#sortByX(order, begin, end, room)
        const { x, y } = this
        for (let index = begin + 1; index < end; index += 1) {
            const point = order[index]
            const pointX = x[point]
            const pointY = y[point]
            let place = index
            while (place > begin) {
                const before = order[place - 1]
                if (
                    x[before] < pointX ||
                    (x[before] === pointX && y[before] <= pointY)
                ) {
                    break
                }
                order[place] = before
                place -= 1
            }
            order[place] = point
            if (index - place > MOST_MOVES) {
                order
                    .subarray(begin, end)
                    .sort(
                        (first, second) =>
                            x[first] - x[second] || y[first] - y[second]
                    )
                return
            }
        }
    }

    /**
     * Sorts the points of one column by X, digit by digit from the lowest one.
     * Points with the same X keep their order.
     * @param {Int32Array} order Point numbers.
     * @param {number} begin First list position.
     * @param {number} end List position after the last point.
     * @param {{ counts: Int32Array, copy: Int32Array }} room Lists for sorting.
     * @returns {void}
     */
    #sortByX(order, begin, end, room) {
        const { x } = this
        const size = end - begin
        let left = Infinity
        let right = -Infinity
        for (let index = begin; index < end; index += 1) {
            const value = x[order[index]]
            if (value < left) left = value
            if (value > right) right = value
        }
        if (right - left >= DISTANCE_LIMIT) {
            order
                .subarray(begin, end)
                .sort((first, second) => x[first] - x[second])
            return
        }
        const bits = 32 - Math.clz32(right - left)
        const passes = Math.ceil(bits / DIGIT_BITS)
        const digit = passes ? Math.ceil(bits / passes) : 0
        const mask = (1 << digit) - 1
        if (room.copy.length < size) {
            room.copy = GerberAreaMemory.grow(room.copy, size)
        }
        const { counts, copy } = room
        for (let shift = 0; shift < bits; shift += digit) {
            counts.fill(0, 0, mask + 1)
            for (let index = 0; index < size; index += 1) {
                const point = order[begin + index]
                copy[index] = point
                counts[((x[point] - left) >>> shift) & mask] += 1
            }
            let place = begin
            for (let value = 0; value <= mask; value += 1) {
                const amount = counts[value]
                counts[value] = place
                place += amount
            }
            for (let index = 0; index < size; index += 1) {
                const point = copy[index]
                const value = ((x[point] - left) >>> shift) & mask
                order[counts[value]] = point
                counts[value] += 1
            }
        }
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
        GerberAreaMemory.give(this.#slots, this.#groups)
        this.#slots = GerberAreaMemory.take(Int32Array, size)
        this.#groups = GerberAreaMemory.takeCleared(Int32Array, size)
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
        this.x = GerberAreaMemory.grow(this.x, this.count + 1)
        this.y = GerberAreaMemory.grow(this.y, this.count + 1)
    }
}

Object.freeze(GerberAreaPoints.prototype)
Object.freeze(GerberAreaPoints)
