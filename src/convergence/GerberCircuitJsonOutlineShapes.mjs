import { GerberCircuitJsonRoundStroke } from './GerberCircuitJsonRoundStroke.mjs'

const CURVE_SEGMENTS = 32

/** Writes the outlines of aperture shapes and macro parts. */
export class GerberCircuitJsonOutlineShapes {
    static #circle = GerberCircuitJsonOutlineShapes.#directions(
        CURVE_SEGMENTS,
        0
    )

    /**
     * Writes a list of points.
     * @param {import('../core/area/GerberAreaCorners.mjs').GerberAreaCorners} corners Receives the outline.
     * @param {unknown} points Points.
     * @returns {void}
     */
    static points(corners, points) {
        if (!Array.isArray(points)) return
        for (const point of points) {
            corners.add(Number(point?.x), Number(point?.y))
        }
    }

    /**
     * Writes a circle.
     * @param {import('../core/area/GerberAreaCorners.mjs').GerberAreaCorners} corners Receives the outline.
     * @param {number} x Center X.
     * @param {number} y Center Y.
     * @param {number} radius Radius.
     * @returns {void}
     */
    static circle(corners, x, y, radius) {
        corners.addAround(x, y, radius, GerberCircuitJsonOutlineShapes.#circle)
    }

    /**
     * Writes a rectangle.
     * @param {import('../core/area/GerberAreaCorners.mjs').GerberAreaCorners} corners Receives the outline.
     * @param {number} x Center X.
     * @param {number} y Center Y.
     * @param {number} width Width.
     * @param {number} height Height.
     * @returns {void}
     */
    static rectangle(corners, x, y, width, height) {
        corners.add(x - width / 2, y - height / 2)
        corners.add(x + width / 2, y - height / 2)
        corners.add(x + width / 2, y + height / 2)
        corners.add(x - width / 2, y + height / 2)
    }

    /**
     * Writes a rectangle whose shorter sides are half circles.
     * @param {import('../core/area/GerberAreaCorners.mjs').GerberAreaCorners} corners Receives the outline.
     * @param {number} x Center X.
     * @param {number} y Center Y.
     * @param {number} width Width.
     * @param {number} height Height.
     * @returns {void}
     */
    static capsule(corners, x, y, width, height) {
        const diameter = Math.min(width, height)
        const reachX = (width - diameter) / 2
        const reachY = (height - diameter) / 2
        GerberCircuitJsonRoundStroke.line(
            corners,
            { x: x - reachX, y: y - reachY },
            { x: x + reachX, y: y + reachY },
            diameter
        )
    }

    /**
     * Writes a regular polygon.
     * @param {import('../core/area/GerberAreaCorners.mjs').GerberAreaCorners} corners Receives the outline.
     * @param {number} x Center X.
     * @param {number} y Center Y.
     * @param {number} radius Radius.
     * @param {unknown} count Vertex count.
     * @param {number} rotation Rotation in degrees.
     * @returns {void}
     */
    static regularPolygon(corners, x, y, radius, count, rotation) {
        const directions = GerberCircuitJsonOutlineShapes.#directions(
            Math.max(3, Math.trunc(Number(count) || 3)),
            (rotation * Math.PI) / 180
        )
        corners.addAround(x, y, radius, directions)
    }

    /**
     * Returns the directions to evenly spaced points on a circle.
     * @param {number} count Number of points.
     * @param {number} offset Angle of the first point in radians.
     * @returns {Float64Array} Cosine and sine of every angle.
     */
    static #directions(count, offset) {
        const directions = new Float64Array(count * 2)
        for (let index = 0; index < count; index += 1) {
            const angle = (index / count) * Math.PI * 2 + offset
            directions[index * 2] = Math.cos(angle)
            directions[index * 2 + 1] = Math.sin(angle)
        }
        return directions
    }
}

Object.freeze(GerberCircuitJsonOutlineShapes.prototype)
Object.freeze(GerberCircuitJsonOutlineShapes)
