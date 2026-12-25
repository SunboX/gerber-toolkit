import { GerberBoundsIndex } from '../core/gerber/GerberBoundsIndex.mjs'

/** Width in mils by which viewers may draw silkscreen wider than it is. */
const MARGIN = 1

/** @typedef {{ minX: number, minY: number, maxX: number, maxY: number }} Bounds Bounds in scene units. */

/**
 * Tells which shapes the silkscreen of a board side comes near. Only those have
 * to be cut out of it, and on boards with many pads they are few.
 */
export class GerberScene3dSilkscreenReach {
    /**
     * Lists the shapes that silkscreen may lie on.
     * @template {Bounds} T
     * @param {T[]} shapes Shapes with their bounds.
     * @param {{ tracks: object[], arcs: object[], fills: object[] }} silkscreen Silkscreen of the side.
     * @returns {T[]} The shapes in their order, without those that have none for sure.
     */
    static of(shapes, silkscreen) {
        const index = new GerberBoundsIndex(shapes)
        const reached = new Set()
        for (const bounds of GerberScene3dSilkscreenReach.#bounds(silkscreen)) {
            for (const shape of index.near(bounds)) reached.add(shape)
        }
        return shapes.filter((shape) => reached.has(shape))
    }

    /**
     * Returns the bounds of everything that a viewer draws on a side.
     * @param {{ tracks: object[], arcs: object[], fills: object[] }} silkscreen Silkscreen of the side.
     * @returns {Iterable<Bounds>}
     */
    static *#bounds({ tracks, arcs, fills }) {
        const around = GerberScene3dSilkscreenReach.#around
        for (const { x1, y1, x2, y2, width } of tracks) {
            const ends = [
                { x: x1, y: y1 },
                { x: x2, y: y2 }
            ]
            yield around(ends, width / 2 + MARGIN)
        }
        for (const { x, y, radius, width } of arcs) {
            yield around([{ x, y }], radius + width / 2 + MARGIN)
        }
        for (const { points } of fills) yield around(points, MARGIN)
    }

    /**
     * Returns the bounds of points with some space around them.
     * @param {{ x: number, y: number }[]} points Points.
     * @param {number} space Space.
     * @returns {Bounds}
     */
    static #around(points, space) {
        const bounds = {
            minX: Infinity,
            minY: Infinity,
            maxX: -Infinity,
            maxY: -Infinity
        }
        for (const { x, y } of points) {
            bounds.minX = Math.min(bounds.minX, x - space)
            bounds.minY = Math.min(bounds.minY, y - space)
            bounds.maxX = Math.max(bounds.maxX, x + space)
            bounds.maxY = Math.max(bounds.maxY, y + space)
        }
        return bounds
    }
}
