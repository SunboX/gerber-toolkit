import { GerberAreaMemory } from './GerberAreaMemory.mjs'

// So few points of one edge are sorted by insertion.
const FEW_NODES = 32

/** Points at which edges have to be split, noted in any order. */
export class GerberAreaNodes {
    /** @type {number} Number of noted points. */
    count = 0
    /** @type {Int32Array} Points in the order of the edges, once sorted. */
    nodes
    /** @type {Int32Array} First point of every edge, once sorted. */
    first
    #edge
    #point

    /** @param {number} capacity Expected number of points. */
    constructor(capacity) {
        this.#edge = GerberAreaMemory.take(Int32Array, capacity)
        this.#point = GerberAreaMemory.take(Int32Array, capacity)
    }

    /**
     * Notes that an edge has to be split at a point.
     * @param {number} edge Edge.
     * @param {number} point Point.
     * @returns {void}
     */
    add(edge, point) {
        const node = this.count
        if (node === this.#edge.length) {
            this.#edge = GerberAreaMemory.grow(this.#edge, node + 1)
            this.#point = GerberAreaMemory.grow(this.#point, node + 1)
        }
        this.#edge[node] = edge
        this.#point[node] = point
        this.count = node + 1
    }

    /**
     * Gathers the points of every edge.
     * @param {number} edgeCount Number of edges.
     * @param {Int32Array} rank Place of every point in the sorted ones.
     * @returns {void}
     */
    gather(edgeCount, rank) {
        const { count } = this
        const nodeEdge = this.#edge
        const nodePoint = this.#point
        const first = GerberAreaMemory.takeCleared(Int32Array, edgeCount + 1)
        const nodes = GerberAreaMemory.take(Int32Array, count)
        for (let node = 0; node < count; node += 1) first[nodeEdge[node]] += 1
        let place = 0
        for (let edge = 0; edge <= edgeCount; edge += 1) {
            place += first[edge]
            first[edge] = place
        }
        // Filling the lists from their ends leaves the places they begin at.
        for (let node = count - 1; node >= 0; node -= 1) {
            const edge = nodeEdge[node]
            first[edge] -= 1
            nodes[first[edge]] = rank[nodePoint[node]]
        }
        this.first = first
        this.nodes = nodes
    }

    /**
     * Sorts the points of one edge in the order in which the edge passes them.
     * A rising edge passes the squares of the grid from left to right and from
     * bottom to top, because it never turns back. A falling one passes those
     * with the same X from top to bottom.
     * @param {number} edge Edge.
     * @param {boolean} isFalling Whether the edge runs down.
     * @param {Float64Array} x X of the sorted points.
     * @returns {void}
     */
    sort(edge, isFalling, x) {
        const { nodes } = this
        const begin = this.first[edge]
        const end = this.first[edge + 1]
        if (end - begin > FEW_NODES) {
            nodes.subarray(begin, end).sort()
        } else {
            for (let index = begin + 1; index < end; index += 1) {
                const node = nodes[index]
                let place = index
                while (place > begin && nodes[place - 1] > node) {
                    nodes[place] = nodes[place - 1]
                    place -= 1
                }
                nodes[place] = node
            }
        }
        if (isFalling) this.#turnColumns(begin, end, x)
    }

    /**
     * Gives the lists back.
     * @returns {void}
     */
    release() {
        GerberAreaMemory.give(this.#edge, this.#point, this.first, this.nodes)
        this.#edge = this.#point = this.first = this.nodes = null
    }

    /**
     * Turns sorted points around wherever they have the same X.
     * @param {number} begin First list position.
     * @param {number} end List position after the last point.
     * @param {Float64Array} x X of the points.
     * @returns {void}
     */
    #turnColumns(begin, end, x) {
        const { nodes } = this
        let first = begin
        while (first < end) {
            let next = first + 1
            while (next < end && x[nodes[next]] === x[nodes[first]]) next += 1
            if (next - first > 1) nodes.subarray(first, next).reverse()
            first = next
        }
    }
}

Object.freeze(GerberAreaNodes.prototype)
Object.freeze(GerberAreaNodes)
