import { GerberAreaMemory } from './GerberAreaMemory.mjs'

/**
 * Points and the edges between them. The points are sorted from left to right
 * and at one X from bottom to top. Edges only meet in common points. Every
 * edge runs to the right, a vertical one up, so it starts at the point with
 * the smaller number. It holds by how much the windings rise when it is
 * crossed from below.
 */
export class GerberAreaMesh {
    /**
     * @param {Float64Array} x X of the sorted points.
     * @param {Float64Array} y Y of the sorted points.
     * @param {number} pointCount Number of points.
     * @param {number} capacity Largest possible number of edges.
     * @param {boolean} isUncut Whether no edge had to be split or moved.
     */
    constructor(x, y, pointCount, capacity, isUncut) {
        this.pointCount = pointCount
        this.isUncut = isUncut
        this.x = x
        this.y = y
        this.count = 0
        this.from = GerberAreaMemory.take(Int32Array, capacity)
        this.to = GerberAreaMemory.take(Int32Array, capacity)
        this.subject = GerberAreaMemory.take(Int32Array, capacity)
        this.clip = GerberAreaMemory.take(Int32Array, capacity)
    }

    /**
     * Appends one edge in its drawing direction.
     * @param {number} from Start point.
     * @param {number} to End point.
     * @param {number} subject Subject winding on the left of the edge.
     * @param {number} clip Clip winding on the left of the edge.
     * @returns {void}
     */
    add(from, to, subject, clip) {
        if (from === to) return
        const index = this.count
        this.count = index + 1
        if (from < to) {
            this.from[index] = from
            this.to[index] = to
            this.subject[index] = subject
            this.clip[index] = clip
        } else {
            this.from[index] = to
            this.to[index] = from
            this.subject[index] = -subject
            this.clip[index] = -clip
        }
    }

    /**
     * Hands the points over and gives the lists of the edges back. The mesh
     * must not be used any more.
     * @returns {{ x: Float64Array, y: Float64Array }} Coordinates of the points.
     */
    dissolve() {
        const { x, y } = this
        GerberAreaMemory.give(this.from, this.to, this.subject, this.clip)
        this.x = this.y = null
        this.from = this.to = this.subject = this.clip = null
        return { x, y }
    }

    /**
     * Gives all lists back.
     * @returns {void}
     */
    release() {
        const { x, y } = this.dissolve()
        GerberAreaMemory.give(x, y)
    }
}

Object.freeze(GerberAreaMesh.prototype)
Object.freeze(GerberAreaMesh)
