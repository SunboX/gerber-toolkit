import { GerberAreaEdges } from './GerberAreaEdges.mjs'

/**
 * Reduces an area to a box on the grid. Every part of its border outside the
 * box moves to the nearest place on the sides. A closed border stays closed
 * that way and nothing changes inside the box.
 */
export class GerberAreaFrame {
    #inner = new GerberAreaEdges()
    #leftSide = []
    #bottomSide = []
    #rightSide = []
    #topSide = []

    /**
     * @param {number} left Left side.
     * @param {number} bottom Lower side.
     * @param {number} right Right side.
     * @param {number} top Upper side.
     */
    constructor(left, bottom, right, top) {
        this.left = left
        this.bottom = bottom
        this.right = right
        this.top = top
    }

    /**
     * Tells whether the area has no border inside the box, so that it covers
     * the box completely or not at all.
     * @returns {boolean} Whether the box looks the same everywhere.
     */
    get isUniform() {
        return this.#inner.count === 0
    }

    /**
     * Tells whether two boxes touch or overlap.
     * @param {{ left: number, bottom: number, right: number, top: number }} other Other box.
     * @returns {boolean} Whether they have a place in common.
     */
    meets(other) {
        return (
            this.left <= other.right &&
            this.right >= other.left &&
            this.bottom <= other.top &&
            this.top >= other.bottom
        )
    }

    /**
     * Tells whether another box lies completely inside this one.
     * @param {{ left: number, bottom: number, right: number, top: number }} other Other box.
     * @returns {boolean} Whether nothing of it is outside.
     */
    contains(other) {
        return (
            this.left <= other.left &&
            this.right >= other.right &&
            this.bottom <= other.bottom &&
            this.top >= other.top
        )
    }

    /**
     * Takes the part of an area that lies in the box.
     * @param {GerberAreaEdges} border Closed border of the area.
     * @returns {void}
     */
    take(border) {
        const { left, bottom, right, top } = this
        const { ax, ay, bx, by, subject, count } = border
        for (let edge = 0; edge < count; edge += 1) {
            const startX = ax[edge]
            const startY = ay[edge]
            const endX = bx[edge]
            const endY = by[edge]
            const low = startY < endY ? startY : endY
            const high = startY < endY ? endY : startY
            if (
                (startX >= left &&
                    endX <= right &&
                    low >= bottom &&
                    high <= top) ||
                endX <= left ||
                startX >= right ||
                high <= bottom ||
                low >= top
            ) {
                // An edge beside the box ends up on one side as a whole.
                this.#add(
                    this.#insideX(startX),
                    this.#insideY(startY),
                    this.#insideX(endX),
                    this.#insideY(endY),
                    subject[edge]
                )
            } else {
                this.#cut(startX, startY, endX, endY, subject[edge])
            }
        }
    }

    /**
     * Appends the reduced area to an edge list.
     * @param {GerberAreaEdges} edges Edge list.
     * @param {boolean} clip Whether the area is the clip instead of the subject.
     * @returns {void}
     */
    appendTo(edges, clip) {
        const { left, bottom, right, top } = this
        edges.append(this.#inner, 0, clip ? 0 : 1, clip ? 1 : 0)
        const add = (startX, startY, endX, endY, winding) => {
            edges.add(
                startX,
                startY,
                endX,
                endY,
                clip ? 0 : winding,
                clip ? winding : 0
            )
        }
        for (const [from, to, winding] of this.#stretches(this.#leftSide)) {
            add(left, from, left, to, winding)
        }
        for (const [from, to, winding] of this.#stretches(this.#bottomSide)) {
            add(from, bottom, to, bottom, winding)
        }
        for (const [from, to, winding] of this.#stretches(this.#rightSide)) {
            add(right, from, right, to, winding)
        }
        for (const [from, to, winding] of this.#stretches(this.#topSide)) {
            add(from, top, to, top, winding)
        }
    }

    /**
     * Gives its lists back. The frame must not be used any more.
     * @returns {void}
     */
    release() {
        this.#inner.release()
    }

    /**
     * Tells for a box without a border inside whether the area covers it.
     * @returns {boolean} Whether the box is covered.
     */
    coversAll() {
        return this.isUniform && this.#stretches(this.#bottomSide).length > 0
    }

    /**
     * Cuts an edge where it enters or leaves the box or one of the areas
     * beside it.
     * @param {number} ax Start X.
     * @param {number} ay Start Y.
     * @param {number} bx End X.
     * @param {number} by End Y.
     * @param {number} winding Winding of the edge.
     * @returns {void}
     */
    #cut(ax, ay, bx, by, winding) {
        const { left, bottom, right, top } = this
        const runX = bx - ax
        const runY = by - ay
        const cuts = []
        for (const x of [left, right]) {
            if (ax < x && bx > x) cuts.push([x, ay + (runY * (x - ax)) / runX])
        }
        for (const y of [bottom, top]) {
            if (ay < y !== by < y) cuts.push([ax + (runX * (y - ay)) / runY, y])
        }
        cuts.sort(
            (first, second) =>
                first[0] - second[0] ||
                (runY < 0 ? second[1] - first[1] : first[1] - second[1])
        )
        cuts.push([bx, by])
        let x = this.#insideX(ax)
        let y = this.#insideY(ay)
        for (const cut of cuts) {
            const nextX = this.#insideX(Math.round(cut[0]))
            const nextY = this.#insideY(Math.round(cut[1]))
            this.#add(x, y, nextX, nextY, winding)
            x = nextX
            y = nextY
        }
    }

    /**
     * Adds a piece of the border that lies in the box or on one of its sides.
     * @param {number} ax Start X.
     * @param {number} ay Start Y.
     * @param {number} bx End X.
     * @param {number} by End Y.
     * @param {number} winding Winding on the left of the piece.
     * @returns {void}
     */
    #add(ax, ay, bx, by, winding) {
        if (ax === bx) {
            if (ay === by) return
            if (ax === this.left) {
                this.#leftSide.push([ay, winding], [by, -winding])
                return
            }
            if (ax === this.right) {
                this.#rightSide.push([ay, winding], [by, -winding])
                return
            }
        } else if (ay === by) {
            if (ay === this.bottom) {
                this.#bottomSide.push([ax, winding], [bx, -winding])
                return
            }
            if (ay === this.top) {
                this.#topSide.push([ax, winding], [bx, -winding])
                return
            }
        }
        this.#inner.add(ax, ay, bx, by, winding, 0)
    }

    /**
     * Sums up the pieces on one side.
     * @param {[number, number][]} changes Places where the winding changes.
     * @returns {[number, number, number][]} Stretches with their winding.
     */
    #stretches(changes) {
        changes.sort((first, second) => first[0] - second[0])
        const stretches = []
        let winding = 0
        for (let index = 0; index < changes.length; index += 1) {
            const [place, change] = changes[index]
            winding += change
            const next = changes[index + 1]
            if (winding && next && next[0] > place) {
                stretches.push([place, next[0], winding])
            }
        }
        return stretches
    }

    /** @param {number} x Place. @returns {number} Nearest X in the box. */
    #insideX(x) {
        return x < this.left ? this.left : x > this.right ? this.right : x
    }

    /** @param {number} y Place. @returns {number} Nearest Y in the box. */
    #insideY(y) {
        return y < this.bottom ? this.bottom : y > this.top ? this.top : y
    }
}

Object.freeze(GerberAreaFrame.prototype)
Object.freeze(GerberAreaFrame)
