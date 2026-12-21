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
     * Rounds the corners of one outline to the grid.
     * @param {import('./GerberAreaCorners.mjs').GerberAreaCorners} corners Outline in millimeters.
     * @param {import('./GerberAreaRing.mjs').GerberAreaRing} ring Receives the corners without repeated ones.
     * @returns {void}
     */
    static outline(corners, ring) {
        const { count, x, y } = corners
        ring.clear()
        for (let index = 0; index < count; index += 1) {
            ring.add(
                GerberAreaGrid.#step(x[index]),
                GerberAreaGrid.#step(y[index])
            )
        }
        ring.close()
    }

    /**
     * Rounds one ring of a polygon to the grid.
     * @param {unknown} points Ring points in millimeters.
     * @param {import('./GerberAreaRing.mjs').GerberAreaRing} ring Receives the corners without repeated ones.
     * @returns {void}
     */
    static ring(points, ring) {
        if (!Array.isArray(points) || !points.length) {
            throw new TypeError(INVALID_GEOMETRY)
        }
        ring.clear()
        for (const point of points) {
            ring.add(
                GerberAreaGrid.#step(point[0]),
                GerberAreaGrid.#step(point[1])
            )
        }
        ring.close()
    }

    /**
     * Checks that a value is a polygon.
     * @param {unknown} polygon Outline and holes in millimeters.
     * @returns {number[][][]} The polygon.
     */
    static polygon(polygon) {
        if (!Array.isArray(polygon) || !polygon.length) {
            throw new TypeError(INVALID_GEOMETRY)
        }
        return polygon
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
