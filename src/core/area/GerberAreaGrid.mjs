import { GerberAreaRing } from './GerberAreaRing.mjs'

const UNITS_PER_MILLIMETER = 1_000_000
// Twice the difference of two coordinates still has to be a whole number.
const COORDINATE_LIMIT = 2 ** 50
const INVALID_GEOMETRY = 'Input geometry is not a valid Polygon or MultiPolygon'

/**
 * Brings images, lists of polygons in millimeters, onto the grid of the area
 * computation. One step is a millionth of a millimeter, the resolution to
 * which the parser rounds coordinates as well.
 */
export class GerberAreaGrid {
    /** @returns {number} Grid steps per millimeter. */
    static get units() {
        return UNITS_PER_MILLIMETER
    }

    /**
     * Rounds one polygon to the grid.
     * @param {number[][][]} polygon Outline and holes in millimeters.
     * @returns {GerberAreaRing[]} Rings on the grid.
     */
    static rings(polygon) {
        if (!Array.isArray(polygon) || !polygon.length) {
            throw new TypeError(INVALID_GEOMETRY)
        }
        return polygon.map((points) => GerberAreaGrid.#ring(points))
    }

    /**
     * Returns the box around an image.
     * @param {number[][][][]} image Polygons with their holes.
     * @returns {{ left: number, bottom: number, right: number, top: number } | null} Box on the grid, or null for an empty image.
     */
    static bounds(image) {
        let left = Infinity
        let bottom = Infinity
        let right = -Infinity
        let top = -Infinity
        for (const [outline] of image) {
            for (const [x, y] of outline) {
                if (x < left) left = x
                if (x > right) right = x
                if (y < bottom) bottom = y
                if (y > top) top = y
            }
        }
        return left <= right
            ? {
                  left: GerberAreaGrid.#step(left),
                  bottom: GerberAreaGrid.#step(bottom),
                  right: GerberAreaGrid.#step(right),
                  top: GerberAreaGrid.#step(top)
              }
            : null
    }

    /**
     * Rounds one ring to the grid and drops repeated points.
     * @param {unknown} points Ring points in millimeters.
     * @returns {GerberAreaRing} Ring on the grid.
     */
    static #ring(points) {
        if (!Array.isArray(points) || !points.length) {
            throw new TypeError(INVALID_GEOMETRY)
        }
        const x = []
        const y = []
        for (const point of points) {
            const pointX = GerberAreaGrid.#step(point[0])
            const pointY = GerberAreaGrid.#step(point[1])
            const last = x.length - 1
            if (last >= 0 && x[last] === pointX && y[last] === pointY) continue
            x.push(pointX)
            y.push(pointY)
        }
        while (x.length > 1 && x[0] === x.at(-1) && y[0] === y.at(-1)) {
            x.pop()
            y.pop()
        }
        return new GerberAreaRing(x, y)
    }

    /**
     * Rounds one coordinate. Coordinates beyond a thousand kilometers end
     * there, so that every number on the grid stays exact.
     * @param {unknown} value Coordinate in millimeters.
     * @returns {number} Grid coordinate.
     */
    static #step(value) {
        const step = Math.round(value * UNITS_PER_MILLIMETER)
        if (typeof value !== 'number' || Number.isNaN(step)) {
            throw new TypeError(INVALID_GEOMETRY)
        }
        // Adding zero turns a negative zero into zero.
        return Math.max(-COORDINATE_LIMIT, Math.min(COORDINATE_LIMIT, step)) + 0
    }
}

Object.freeze(GerberAreaGrid.prototype)
Object.freeze(GerberAreaGrid)
