import { GerberCircuitJsonArcSampler } from './GerberCircuitJsonArcSampler.mjs'

const HALF_CIRCLE_SEGMENTS = 16

/** Builds the outlines of strokes that are drawn with a round pen. */
export class GerberCircuitJsonRoundStroke {
    /**
     * Builds the outline of a straight stroke: one half circle around each end.
     * A stroke without a length is the dot of the pen.
     * @param {{ x: number, y: number }} start Start of the center line.
     * @param {{ x: number, y: number }} end End of the center line.
     * @param {number} width Pen diameter.
     * @returns {{ x: number, y: number }[]} Outline points.
     */
    static line(start, end, width) {
        const radius = width / 2
        const from = { x: Number(start.x), y: Number(start.y) }
        const to = { x: Number(end.x), y: Number(end.y) }
        const right = Math.atan2(to.y - from.y, to.x - from.x) - Math.PI / 2
        return [
            ...GerberCircuitJsonRoundStroke.#halfCircle(to, radius, right, 1),
            ...GerberCircuitJsonRoundStroke.#halfCircle(
                from,
                radius,
                right + Math.PI,
                1
            )
        ]
    }

    /**
     * Builds the outline of an arc stroke: its outer side, a half circle around
     * the end, its inner side, and a half circle around the start.
     * @param {Record<string, any>} arc Native arc.
     * @param {number} width Pen diameter.
     * @returns {{ x: number, y: number }[]} Outline points.
     */
    static arc(arc, width) {
        const points = GerberCircuitJsonArcSampler.points(arc)
        const start = points[0]
        const end = points.at(-1)
        const center = {
            x: start.x + (Number(arc.i) || 0),
            y: start.y + (Number(arc.j) || 0)
        }
        if (center.x === start.x && center.y === start.y) {
            return GerberCircuitJsonRoundStroke.line(start, end, width)
        }
        const radius = width / 2
        const turn = arc.clockwise ? -1 : 1
        const rays = points.map((point) => ({
            angle: Math.atan2(point.y - center.y, point.x - center.x),
            distance: Math.hypot(point.x - center.x, point.y - center.y)
        }))
        // A pen that reaches over the center covers all of the inner side. Its
        // border would turn around there and cancel covered places.
        const side = (offset) =>
            rays.map(({ angle, distance }) =>
                GerberCircuitJsonRoundStroke.#place(
                    center,
                    Math.max(distance + offset, 0),
                    angle
                )
            )
        return [
            ...side(radius),
            ...GerberCircuitJsonRoundStroke.#halfCircle(
                end,
                radius,
                rays.at(-1).angle,
                turn
            ),
            ...side(-radius).reverse(),
            ...GerberCircuitJsonRoundStroke.#halfCircle(
                start,
                radius,
                rays[0].angle + Math.PI,
                turn
            )
        ]
    }

    /**
     * Samples a half circle including both of its ends.
     * @param {{ x: number, y: number }} center Center.
     * @param {number} radius Radius.
     * @param {number} from Angle of the first point in radians.
     * @param {1 | -1} turn Counterclockwise or clockwise.
     * @returns {{ x: number, y: number }[]} Points.
     */
    static #halfCircle(center, radius, from, turn) {
        return Array.from({ length: HALF_CIRCLE_SEGMENTS + 1 }, (_, index) =>
            GerberCircuitJsonRoundStroke.#place(
                center,
                radius,
                from + (turn * Math.PI * index) / HALF_CIRCLE_SEGMENTS
            )
        )
    }

    /**
     * Returns the place in one direction from a center.
     * @param {{ x: number, y: number }} center Center.
     * @param {number} distance Distance.
     * @param {number} angle Direction in radians.
     * @returns {{ x: number, y: number }} Place.
     */
    static #place(center, distance, angle) {
        return {
            x: center.x + Math.cos(angle) * distance,
            y: center.y + Math.sin(angle) * distance
        }
    }
}

Object.freeze(GerberCircuitJsonRoundStroke.prototype)
Object.freeze(GerberCircuitJsonRoundStroke)
