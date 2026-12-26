import { GerberArcSampler } from '../core/gerber/GerberArcSampler.mjs'

/** @typedef {{ x: number, y: number }} Point Place in millimeters. */

/**
 * Knows the line along which a round pen runs. A stroke and a hole overlap
 * where their middle lines are closer to each other than both radii.
 */
export class GerberScene3dMiddleLine {
    /**
     * Returns the middle line of a stroke.
     * @param {object} placed Line or arc.
     * @returns {Point[]} At least two points, equal ones for a dot.
     */
    static of(placed) {
        return placed.type === 'arc'
            ? GerberArcSampler.points(placed)
            : [
                  { x: placed.x1, y: placed.y1 },
                  { x: placed.x2, y: placed.y2 }
              ]
    }

    /**
     * Measures how far a middle line is from a point or from the middle line
     * of a slot.
     * @param {Point[]} line Middle line.
     * @param {Point[]} ends The point, or both ends of the slot.
     * @returns {number} Millimeters, zero where they cross.
     */
    static distance(line, [start, end]) {
        let least = Infinity
        for (let index = 1; index < line.length; index += 1) {
            const from = line[index - 1]
            const to = line[index]
            least = Math.min(
                least,
                end
                    ? GerberScene3dMiddleLine.#between(from, to, start, end)
                    : GerberScene3dMiddleLine.#toPiece(start, from, to)
            )
        }
        return Math.sqrt(least)
    }

    /**
     * Returns the squared distance between two straight pieces.
     * @param {Point} from Start of the first one.
     * @param {Point} to End of the first one.
     * @param {Point} start Start of the second one.
     * @param {Point} end End of the second one.
     * @returns {number}
     */
    static #between(from, to, start, end) {
        const side = (a, b, { x, y }) =>
            (b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x)
        const isCrossing =
            side(from, to, start) * side(from, to, end) < 0 &&
            side(start, end, from) * side(start, end, to) < 0
        const toPiece = GerberScene3dMiddleLine.#toPiece
        return isCrossing
            ? 0
            : Math.min(
                  toPiece(from, start, end),
                  toPiece(to, start, end),
                  toPiece(start, from, to),
                  toPiece(end, from, to)
              )
    }

    /**
     * Returns the squared distance of a point to a straight piece.
     * @param {Point} point Point.
     * @param {Point} from Start of the piece.
     * @param {Point} to End of the piece.
     * @returns {number}
     */
    static #toPiece({ x, y }, from, to) {
        const runX = to.x - from.x
        const runY = to.y - from.y
        const toX = x - from.x
        const toY = y - from.y
        const square = runX * runX + runY * runY
        const share = square ? (toX * runX + toY * runY) / square : 0
        const inside = Math.max(0, Math.min(1, share))
        const besideX = toX - inside * runX
        const besideY = toY - inside * runY
        return besideX * besideX + besideY * besideY
    }
}
