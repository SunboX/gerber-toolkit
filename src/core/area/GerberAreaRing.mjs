import { GerberAreaArithmetic } from './GerberAreaArithmetic.mjs'

const FIRST_CAPACITY = 64

/**
 * One closed ring on the grid. It may be drawn in any direction and may cross
 * or touch itself. The same ring can take one outline after the other.
 */
export class GerberAreaRing {
    #x
    #y
    #size = 0

    /** @param {number} [capacity] Expected number of corners. */
    constructor(capacity = FIRST_CAPACITY) {
        const size = Math.max(1, capacity)
        this.#x = new Float64Array(size)
        this.#y = new Float64Array(size)
    }

    /** @returns {number} Number of corners. */
    get size() {
        return this.#size
    }

    /**
     * Drops all corners.
     * @returns {void}
     */
    clear() {
        this.#size = 0
    }

    /**
     * Appends one corner. A corner that repeats the last one is left out.
     * @param {number} x Corner X.
     * @param {number} y Corner Y.
     * @returns {void}
     */
    add(x, y) {
        const last = this.#size - 1
        if (last >= 0 && this.#x[last] === x && this.#y[last] === y) return
        if (last + 1 === this.#x.length) this.#resize(this.#x.length * 2)
        this.#x[last + 1] = x
        this.#y[last + 1] = y
        this.#size = last + 2
    }

    /**
     * Drops corners at the end that repeat the first one.
     * @returns {void}
     */
    close() {
        const x = this.#x
        const y = this.#y
        while (
            this.#size > 1 &&
            x[0] === x[this.#size - 1] &&
            y[0] === y[this.#size - 1]
        ) {
            this.#size -= 1
        }
    }

    /** @returns {GerberAreaRing} Ring of its own with the same corners. */
    copy() {
        const ring = new GerberAreaRing(this.#size)
        ring.#x.set(this.#x.subarray(0, this.#size))
        ring.#y.set(this.#y.subarray(0, this.#size))
        ring.#size = this.#size
        return ring
    }

    /**
     * Changes the room for corners.
     * @param {number} capacity New number of corners that fit.
     * @returns {void}
     */
    #resize(capacity) {
        const x = new Float64Array(capacity)
        const y = new Float64Array(capacity)
        x.set(this.#x)
        y.set(this.#y)
        this.#x = x
        this.#y = y
    }

    /**
     * Returns how far the ring reaches to the left and to the right.
     * @returns {{ left: number, right: number }} Smallest and largest X.
     */
    reach() {
        let left = Infinity
        let right = -Infinity
        for (let index = 0; index < this.#size; index += 1) {
            const x = this.#x[index]
            if (x < left) left = x
            if (x > right) right = x
        }
        return { left, right }
    }

    /**
     * Appends all sides in drawing order.
     * @param {import('./GerberAreaEdges.mjs').GerberAreaEdges} edges Edge list.
     * @param {number} winding Winding on the left of every side.
     * @param {boolean} clip Whether the ring belongs to the clip.
     * @param {number} [shift] Steps to move the ring to the right.
     * @returns {void}
     */
    appendTo(edges, winding, clip, shift = 0) {
        const x = this.#x
        const y = this.#y
        const subject = clip ? 0 : winding
        const other = clip ? winding : 0
        const length = this.#size
        let previous = length - 1
        for (let index = 0; index < length; index += 1) {
            edges.add(
                x[previous] + shift,
                y[previous],
                x[index] + shift,
                y[index],
                subject,
                other
            )
            previous = index
        }
    }

    /**
     * Returns the direction of a ring that does not cross itself. It shows at
     * the leftmost, lowest corner.
     * @returns {number} 1 counterclockwise, -1 clockwise.
     */
    direction() {
        const x = this.#x
        const y = this.#y
        const length = this.#size
        let corner = 0
        for (let index = 1; index < length; index += 1) {
            if (
                x[index] < x[corner] ||
                (x[index] === x[corner] && y[index] < y[corner])
            ) {
                corner = index
            }
        }
        const before = corner ? corner - 1 : length - 1
        const after = corner + 1 === length ? 0 : corner + 1
        return GerberAreaArithmetic.side(
            x[before],
            y[before],
            x[corner],
            y[corner],
            x[after],
            y[after]
        ) > 0
            ? 1
            : -1
    }

    /**
     * Returns the direction of a ring that always turns to the same side and
     * runs around once.
     * @returns {number} 1 counterclockwise, -1 clockwise, 0 for a ring that is not convex.
     */
    convexDirection() {
        const x = this.#x
        const y = this.#y
        const length = this.#size
        let previousX = x[length - 1]
        let previousY = y[length - 1]
        let forward =
            x[length - 2] < previousX ||
            (x[length - 2] === previousX && y[length - 2] < previousY)
        let direction = 0
        let reversals = 0
        for (let index = 0; index < length; index += 1) {
            const next = index + 1 === length ? 0 : index + 1
            const turn = GerberAreaArithmetic.side(
                previousX,
                previousY,
                x[index],
                y[index],
                x[next],
                y[next]
            )
            if (turn > 0) {
                if (direction < 0) return 0
                direction = 1
            } else if (turn < 0) {
                if (direction > 0) return 0
                direction = -1
            }
            const runsForward =
                previousX < x[index] ||
                (previousX === x[index] && previousY < y[index])
            if (runsForward !== forward) reversals += 1
            forward = runsForward
            previousX = x[index]
            previousY = y[index]
        }
        // A ring that runs around more than once turns back more often.
        return reversals === 2 ? direction : 0
    }

    /**
     * Tells whether no side of the ring touches or crosses another one.
     * @returns {boolean} Whether the ring keeps clear of itself.
     */
    isSimple() {
        const x = this.#x
        const y = this.#y
        const length = this.#size
        for (let first = 0; first < length; first += 1) {
            const end = first + 1 === length ? 0 : first + 1
            const left = x[first] < x[end] ? x[first] : x[end]
            const right = x[first] < x[end] ? x[end] : x[first]
            const low = y[first] < y[end] ? y[first] : y[end]
            const high = y[first] < y[end] ? y[end] : y[first]
            for (let second = first + 1; second < length; second += 1) {
                const last = second + 1 === length ? 0 : second + 1
                if (
                    (x[second] > right && x[last] > right) ||
                    (x[second] < left && x[last] < left) ||
                    (y[second] > high && y[last] > high) ||
                    (y[second] < low && y[last] < low)
                ) {
                    continue
                }
                if (second === end || last === first) {
                    if (this.#turnsBack(first, second, second === end)) {
                        return false
                    }
                } else if (this.#meets(first, end, second, last)) {
                    return false
                }
            }
        }
        return true
    }

    /**
     * Tells whether a side runs back over the one before it.
     * @param {number} first First corner of one side.
     * @param {number} second First corner of the other side.
     * @param {boolean} follows Whether the other side follows the first one.
     * @returns {boolean} Whether both lie on each other.
     */
    #turnsBack(first, second, follows) {
        const x = this.#x
        const y = this.#y
        const before = follows ? first : second
        const corner = follows ? second : first
        const after = corner + 1 === this.#size ? 0 : corner + 1
        return (
            GerberAreaArithmetic.side(
                x[before],
                y[before],
                x[corner],
                y[corner],
                x[after],
                y[after]
            ) === 0 &&
            (x[corner] - x[before]) * (x[after] - x[corner]) +
                (y[corner] - y[before]) * (y[after] - y[corner]) <
                0
        )
    }

    /**
     * Tells whether two sides without a common corner touch or cross. Their
     * frames have to overlap.
     * @param {number} a First corner of one side.
     * @param {number} b Second corner of this side.
     * @param {number} c First corner of the other side.
     * @param {number} d Second corner of the other side.
     * @returns {boolean} Whether they have a place in common.
     */
    #meets(a, b, c, d) {
        const x = this.#x
        const y = this.#y
        const side = GerberAreaArithmetic.side
        const start = side(x[a], y[a], x[b], y[b], x[c], y[c])
        const end = side(x[a], y[a], x[b], y[b], x[d], y[d])
        if ((start > 0 && end > 0) || (start < 0 && end < 0)) return false
        const from = side(x[c], y[c], x[d], y[d], x[a], y[a])
        const to = side(x[c], y[c], x[d], y[d], x[b], y[b])
        return !((from > 0 && to > 0) || (from < 0 && to < 0))
    }
}

Object.freeze(GerberAreaRing.prototype)
Object.freeze(GerberAreaRing)
