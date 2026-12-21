const FIRST_CAPACITY = 64

/**
 * Corners of one outline in millimeters. The same list can be used for one
 * outline after the other, so building an outline leaves nothing behind.
 */
export class GerberAreaCorners {
    /** @type {number} Number of corners. */
    count = 0
    /** @type {Float64Array} Corner X. */
    x = new Float64Array(FIRST_CAPACITY)
    /** @type {Float64Array} Corner Y. */
    y = new Float64Array(FIRST_CAPACITY)

    /**
     * Drops all corners.
     * @returns {GerberAreaCorners} This list.
     */
    clear() {
        this.count = 0
        return this
    }

    /**
     * Appends one corner. A corner without finite coordinates is left out.
     * @param {number} x Corner X.
     * @param {number} y Corner Y.
     * @returns {void}
     */
    add(x, y) {
        if (!Number.isFinite(x) || !Number.isFinite(y)) return
        const index = this.count
        if (index === this.x.length) this.#grow()
        this.x[index] = x
        this.y[index] = y
        this.count = index + 1
    }

    /**
     * Appends corners at the same distance from a center.
     * @param {number} x Center X.
     * @param {number} y Center Y.
     * @param {number} distance Distance.
     * @param {Float64Array} directions Cosine and sine of every angle.
     * @returns {void}
     */
    addAround(x, y, distance, directions) {
        for (let index = 0; index < directions.length; index += 2) {
            const cornerX = x + directions[index] * distance
            const cornerY = y + directions[index + 1] * distance
            if (!Number.isFinite(cornerX) || !Number.isFinite(cornerY)) continue
            const corner = this.count
            if (corner === this.x.length) this.#grow()
            this.x[corner] = cornerX
            this.y[corner] = cornerY
            this.count = corner + 1
        }
    }

    /**
     * Scales and turns all corners around a point.
     * @param {number} x Point X.
     * @param {number} y Point Y.
     * @param {number} scaleX Scale to the right, negative to mirror.
     * @param {number} scaleY Scale upwards, negative to mirror.
     * @param {number} rotation Counterclockwise rotation in degrees.
     * @returns {void}
     */
    transform(x, y, scaleX, scaleY, rotation) {
        const radians = (rotation * Math.PI) / 180
        const cosine = Math.cos(radians)
        const sine = Math.sin(radians)
        for (let index = 0; index < this.count; index += 1) {
            const localX = (this.x[index] - x) * scaleX
            const localY = (this.y[index] - y) * scaleY
            this.x[index] = x + localX * cosine - localY * sine
            this.y[index] = y + localX * sine + localY * cosine
        }
    }

    /**
     * Returns the outline as an image.
     * @returns {number[][][][]} Image with one closed ring, or an empty one for less than three corners.
     */
    image() {
        const { count, x, y } = this
        if (count < 3) return []
        const ring = []
        for (let index = 0; index < count; index += 1) {
            ring.push([x[index], y[index]])
        }
        if (x[0] !== x[count - 1] || y[0] !== y[count - 1]) {
            ring.push([x[0], y[0]])
        }
        return [[ring]]
    }

    /**
     * Doubles the room for corners.
     * @returns {void}
     */
    #grow() {
        for (const key of ['x', 'y']) {
            const larger = new Float64Array(this.count * 2)
            larger.set(this[key])
            this[key] = larger
        }
    }
}

Object.freeze(GerberAreaCorners.prototype)
Object.freeze(GerberAreaCorners)
