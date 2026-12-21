import { GerberCircuitJsonArcSampler } from './GerberCircuitJsonArcSampler.mjs'

const HALF_CIRCLE_SEGMENTS = 16
// Most strokes run in few directions, so as many half circles are kept.
const MOST_DIRECTIONS = 256

/** Writes the outlines of strokes that are drawn with a round pen. */
export class GerberCircuitJsonRoundStroke {
    static #directions = new Map()
    static #latest = new Float64Array((HALF_CIRCLE_SEGMENTS + 1) * 2)

    /**
     * Writes the outline of a straight stroke: one half circle around each end.
     * A stroke without a length is the dot of the pen.
     * @param {import('../core/area/GerberAreaCorners.mjs').GerberAreaCorners} corners Receives the outline.
     * @param {{ x: number, y: number }} start Start of the center line.
     * @param {{ x: number, y: number }} end End of the center line.
     * @param {number} width Pen diameter.
     * @returns {void}
     */
    static line(corners, start, end, width) {
        const radius = width / 2
        const fromX = Number(start.x)
        const fromY = Number(start.y)
        const toX = Number(end.x)
        const toY = Number(end.y)
        const right = Math.atan2(toY - fromY, toX - fromX) - Math.PI / 2
        const halfCircle = GerberCircuitJsonRoundStroke.#halfCircle
        halfCircle(corners, toX, toY, radius, right, 1)
        halfCircle(corners, fromX, fromY, radius, right + Math.PI, 1)
    }

    /**
     * Writes the outline of an arc stroke: its outer side, a half circle around
     * the end, its inner side, and a half circle around the start.
     * @param {import('../core/area/GerberAreaCorners.mjs').GerberAreaCorners} corners Receives the outline.
     * @param {Record<string, any>} arc Native arc.
     * @param {number} width Pen diameter.
     * @returns {void}
     */
    static arc(corners, arc, width) {
        const points = GerberCircuitJsonArcSampler.points(arc)
        const start = points[0]
        const end = points.at(-1)
        const centerX = start.x + (Number(arc.i) || 0)
        const centerY = start.y + (Number(arc.j) || 0)
        if (centerX === start.x && centerY === start.y) {
            GerberCircuitJsonRoundStroke.line(corners, start, end, width)
            return
        }
        const radius = width / 2
        const turn = arc.clockwise ? -1 : 1
        const rays = points.map((point) => ({
            angle: Math.atan2(point.y - centerY, point.x - centerX),
            distance: Math.hypot(point.x - centerX, point.y - centerY)
        }))
        // A pen that reaches over the center covers all of the inner side. Its
        // border would turn around there and cancel covered places.
        const add = ({ angle, distance }, offset) => {
            const reach = Math.max(distance + offset, 0)
            corners.add(
                centerX + Math.cos(angle) * reach,
                centerY + Math.sin(angle) * reach
            )
        }
        const halfCircle = GerberCircuitJsonRoundStroke.#halfCircle
        for (const ray of rays) add(ray, radius)
        halfCircle(corners, end.x, end.y, radius, rays.at(-1).angle, turn)
        for (const ray of rays.toReversed()) add(ray, -radius)
        halfCircle(
            corners,
            start.x,
            start.y,
            radius,
            rays[0].angle + Math.PI,
            turn
        )
    }

    /**
     * Writes a half circle including both of its ends.
     * @param {import('../core/area/GerberAreaCorners.mjs').GerberAreaCorners} corners Receives the points.
     * @param {number} x Center X.
     * @param {number} y Center Y.
     * @param {number} radius Radius.
     * @param {number} from Angle of the first point in radians.
     * @param {1 | -1} turn Counterclockwise or clockwise.
     * @returns {void}
     */
    static #halfCircle(corners, x, y, radius, from, turn) {
        corners.addAround(
            x,
            y,
            radius,
            GerberCircuitJsonRoundStroke.#directionsOf(from, turn)
        )
    }

    /**
     * Returns the directions to the points of a half circle.
     * @param {number} from Angle of the first point in radians.
     * @param {1 | -1} turn Counterclockwise or clockwise.
     * @returns {Float64Array} Cosine and sine of every angle, valid until the next call.
     */
    static #directionsOf(from, turn) {
        const known = GerberCircuitJsonRoundStroke.#directions
        const kept = turn > 0 ? known.get(from) : undefined
        if (kept) return kept
        const directions = GerberCircuitJsonRoundStroke.#latest
        for (let index = 0; index <= HALF_CIRCLE_SEGMENTS; index += 1) {
            const angle = from + (turn * Math.PI * index) / HALF_CIRCLE_SEGMENTS
            directions[index * 2] = Math.cos(angle)
            directions[index * 2 + 1] = Math.sin(angle)
        }
        if (turn > 0 && known.size < MOST_DIRECTIONS) {
            known.set(from, directions.slice())
        }
        return directions
    }
}

Object.freeze(GerberCircuitJsonRoundStroke.prototype)
Object.freeze(GerberCircuitJsonRoundStroke)
