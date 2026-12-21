import { GerberAreaArithmetic } from './GerberAreaArithmetic.mjs'
import { GerberAreaMemory } from './GerberAreaMemory.mjs'

const BROKEN_BORDER = 'The border of an area is not closed'

/**
 * Follows the border of an area and collects its polygons: an outline that
 * runs counterclockwise and the holes in it that run clockwise. Rings start at
 * their leftmost point and touch themselves nowhere.
 */
export class GerberAreaRings {
    /**
     * Collects the polygons of an area from left to right.
     * @param {import('./GerberAreaSweep.mjs').GerberAreaSweep} sweep Area with its border.
     * @param {number} units Grid steps per unit of the result.
     * @returns {number[][][][]} Polygons with closed rings.
     */
    static polygons(sweep, units) {
        const polygons = []
        const owner = GerberAreaMemory.take(Int32Array, sweep.count)
        for (const { first, edges } of GerberAreaRings.#rings(sweep)) {
            // The border below a hole belongs to the polygon around the hole.
            const outline = sweep.border[first] > 0
            const index = outline ? polygons.length : owner[sweep.lower[first]]
            const points = GerberAreaRings.#points(sweep, edges, first, units)
            if (outline) polygons.push([points])
            else polygons[index].push(points)
            for (const edge of edges) owner[edge] = index
        }
        GerberAreaMemory.give(owner)
        return polygons
    }

    /**
     * Follows every border edge once. A path that comes back to one of its
     * points closes a ring there.
     * @param {import('./GerberAreaSweep.mjs').GerberAreaSweep} sweep Area with its border.
     * @returns {{ first: number, edges: number[] }[]} Rings by their first edge.
     */
    static #rings(sweep) {
        const { border, count, next, pointCount } = sweep
        const followed = GerberAreaMemory.takeCleared(Uint8Array, count)
        const steps = GerberAreaMemory.takeCleared(Int32Array, pointCount)
        const rings = []
        const close = (edges) => {
            let first = edges[0]
            for (const edge of edges) {
                if (edge < first) first = edge
                steps[GerberAreaRings.#start(sweep, edge)] = 0
            }
            rings.push({ first, edges })
        }
        for (let begin = 0; begin < count; begin += 1) {
            if (!border[begin] || followed[begin]) continue
            const path = []
            let edge = begin
            do {
                // Without this check a broken border would be followed forever.
                if (followed[edge]) throw new Error(BROKEN_BORDER)
                followed[edge] = 1
                const point = GerberAreaRings.#start(sweep, edge)
                if (steps[point]) close(path.splice(steps[point] - 1))
                path.push(edge)
                steps[point] = path.length
                edge = next[edge]
            } while (edge !== begin)
            close(path)
        }
        GerberAreaMemory.give(followed, steps)
        return rings.sort((left, right) => left.first - right.first)
    }

    /**
     * Returns the point a border edge starts at with the area on its left.
     * @param {import('./GerberAreaSweep.mjs').GerberAreaSweep} sweep Area.
     * @param {number} edge Border edge.
     * @returns {number} Point.
     */
    static #start(sweep, edge) {
        return sweep.border[edge] > 0 ? sweep.from[edge] : sweep.to[edge]
    }

    /**
     * Returns the corners of one ring. Points on a straight line are left out.
     * @param {import('./GerberAreaSweep.mjs').GerberAreaSweep} sweep Area.
     * @param {number[]} edges Ring edges in drawing order.
     * @param {number} first Leftmost, lowest edge of the ring.
     * @param {number} units Grid steps per unit of the result.
     * @returns {number[][]} Closed ring.
     */
    static #points(sweep, edges, first, units) {
        const { x, y } = sweep
        const { length } = edges
        // The first edge of a hole ends at the leftmost point.
        const offset = edges.indexOf(first) + (sweep.border[first] > 0 ? 0 : 1)
        const point = (index) =>
            GerberAreaRings.#start(sweep, edges[(offset + index) % length])
        let previous = point(0)
        let current = point(1)
        const ring = [[x[previous] / units, y[previous] / units]]
        for (let index = 1; index < length; index += 1) {
            const following = point(index + 1)
            const turn = GerberAreaArithmetic.side(
                x[previous],
                y[previous],
                x[current],
                y[current],
                x[following],
                y[following]
            )
            if (turn !== 0) {
                ring.push([x[current] / units, y[current] / units])
                previous = current
            }
            current = following
        }
        ring.push([...ring[0]])
        return ring
    }
}

Object.freeze(GerberAreaRings.prototype)
Object.freeze(GerberAreaRings)
