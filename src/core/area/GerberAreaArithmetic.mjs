// Whole numbers below this size multiply and subtract without rounding.
const EXACT_LIMIT = 2 ** 53
// Share of two larger products that rounding cannot reach.
const ROUNDING_SHARE = 2 ** -50
// Coordinates below this size keep a crossing accurate far beyond a grid step.
const CROSSING_LIMIT = 2 ** 36
// A crossing nearer to the middle between two grid steps is computed exactly.
const DOUBT = 1 / 1024

/**
 * Decides how whole grid points and edges lie to each other. No decision
 * depends on rounding: where a floating point result is not certain, it is
 * computed again with whole numbers of any length. Edges run to the right, a
 * vertical edge runs up.
 */
export class GerberAreaArithmetic {
    /**
     * Tells on which side of a directed edge a point lies.
     * @param {number} ax Edge start X.
     * @param {number} ay Edge start Y.
     * @param {number} bx Edge end X.
     * @param {number} by Edge end Y.
     * @param {number} px Point X.
     * @param {number} py Point Y.
     * @returns {number} Positive on the left, negative on the right, zero on the line. The size is only exact where the point is near the line.
     */
    static side(ax, ay, bx, by, px, py) {
        const left = (bx - ax) * (py - ay)
        const right = (by - ay) * (px - ax)
        const size = Math.abs(left) + Math.abs(right)
        const distance = left - right
        if (
            size < EXACT_LIMIT ||
            Math.abs(distance) > 2 * EXACT_LIMIT + size * ROUNDING_SHARE
        ) {
            return distance
        }
        return GerberAreaArithmetic.#exactSide(
            bx - ax,
            by - ay,
            px - ax,
            py - ay
        )
    }

    /**
     * Tells on which side of an edge a point lies, without any rounding.
     * @param {number} runX Way of the edge to the right.
     * @param {number} runY Way of the edge up.
     * @param {number} x Way from the start of the edge to the point.
     * @param {number} y Way up to the point.
     * @returns {number} Positive on the left, negative on the right, zero on the line.
     */
    static #exactSide(runX, runY, x, y) {
        return Number(BigInt(runX) * BigInt(y) - BigInt(runY) * BigInt(x))
    }

    /**
     * Tells whether an edge passes the square of one grid step around a point.
     * The square owns its left and lower side only, so every place on the
     * plane belongs to exactly one point.
     * @param {number} ax Edge start X.
     * @param {number} ay Edge start Y.
     * @param {number} bx Edge end X.
     * @param {number} by Edge end Y.
     * @param {number} px Point X.
     * @param {number} py Point Y.
     * @returns {boolean} Whether the edge passes the point.
     */
    static passes(ax, ay, bx, by, px, py) {
        if (px < ax || px > bx) return false
        const falling = by < ay
        if (falling ? py < by || py > ay : py < ay || py > by) return false
        return GerberAreaArithmetic.isPassed(
            bx - ax,
            by - ay,
            GerberAreaArithmetic.side(ax, ay, bx, by, px, py)
        )
    }

    /**
     * Tells whether an edge passes the square around a point in the frame of
     * the edge.
     * @param {number} runX Way of the edge to the right.
     * @param {number} runY Way of the edge up.
     * @param {number} side Side of the edge on which the point lies.
     * @returns {boolean} Whether the edge passes the point.
     */
    static isPassed(runX, runY, side) {
        const reach = runX + Math.abs(runY)
        const doubled = 2 * side
        if (doubled < reach && doubled > -reach) return true
        // Only a falling edge can run through the lower left corner.
        return runY < 0 && doubled === reach
    }

    /**
     * Rounds the crossing of two edges to the grid. The edges have to cross.
     * @param {number} ax First edge start X.
     * @param {number} ay First edge start Y.
     * @param {number} bx First edge end X.
     * @param {number} by First edge end Y.
     * @param {number} cx Second edge start X.
     * @param {number} cy Second edge start Y.
     * @param {number} dx Second edge end X.
     * @param {number} dy Second edge end Y.
     * @param {Float64Array} target Receives X and Y.
     * @returns {void}
     */
    static crossing(ax, ay, bx, by, cx, cy, dx, dy, target) {
        const runX = bx - ax
        const runY = by - ay
        const otherX = dx - cx
        const otherY = dy - cy
        const across = runX * otherY - runY * otherX
        const along = (cx - ax) * otherY - (cy - ay) * otherX
        const size =
            Math.abs(ax) + Math.abs(ay) + Math.abs(runX) + Math.abs(runY)
        if (
            size < CROSSING_LIMIT &&
            Math.abs(runX * otherY) < EXACT_LIMIT &&
            Math.abs(runY * otherX) < EXACT_LIMIT &&
            Math.abs((cx - ax) * otherY) < EXACT_LIMIT &&
            Math.abs((cy - ay) * otherX) < EXACT_LIMIT
        ) {
            const share = along / across
            const x = ax + share * runX + 0.5
            const y = ay + share * runY + 0.5
            const gridX = Math.floor(x)
            const gridY = Math.floor(y)
            if (
                x - gridX > DOUBT &&
                x - gridX < 1 - DOUBT &&
                y - gridY > DOUBT &&
                y - gridY < 1 - DOUBT
            ) {
                target[0] = gridX
                target[1] = gridY
                return
            }
        }
        const exactAcross =
            BigInt(runX) * BigInt(otherY) - BigInt(runY) * BigInt(otherX)
        const exactAlong =
            BigInt(cx - ax) * BigInt(otherY) - BigInt(cy - ay) * BigInt(otherX)
        target[0] =
            ax +
            GerberAreaArithmetic.#roundedShare(runX, exactAlong, exactAcross)
        target[1] =
            ay +
            GerberAreaArithmetic.#roundedShare(runY, exactAlong, exactAcross)
    }

    /**
     * Rounds a share of a length to the next whole number, halves upwards.
     * @param {number} length Whole length.
     * @param {bigint} numerator Share numerator.
     * @param {bigint} denominator Share denominator.
     * @returns {number} Rounded product.
     */
    static #roundedShare(length, numerator, denominator) {
        const sign = denominator < 0n ? -1n : 1n
        const divisor = 2n * denominator * sign
        const dividend =
            2n * BigInt(length) * numerator * sign + denominator * sign
        const quotient = dividend / divisor
        // Division of big integers drops the fraction, also below zero.
        return Number(
            dividend < 0n && quotient * divisor !== dividend
                ? quotient - 1n
                : quotient
        )
    }
}

Object.freeze(GerberAreaArithmetic.prototype)
Object.freeze(GerberAreaArithmetic)
