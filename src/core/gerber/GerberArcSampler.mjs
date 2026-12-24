/** Share of a piece by which an arc may be longer before it is cut again. */
const PIECE_TOLERANCE = 1e-6

/** Follows native Gerber arcs along the way that their file states. */
export class GerberArcSampler {
    /**
     * Samples one Gerber arc with at most five-degree segments. A line has no
     * center, so only its ends are returned.
     * @param {Record<string, any>} arc Native arc.
     * @returns {{ x: number, y: number }[]} Sampled points.
     */
    static points(arc) {
        const course = GerberArcSampler.#course(arc)
        const steps = Math.max(
            1,
            Math.ceil(Math.abs(course.sweep) / (Math.PI / 36))
        )
        return Array.from({ length: steps + 1 }, (_, index) =>
            index === steps
                ? { x: course.x2, y: course.y2 }
                : GerberArcSampler.#pointAt(course, index, steps)
        )
    }

    /**
     * Returns endpoints plus every analytic cardinal extremum on the directed
     * sweep, avoiding sampled-bounds underestimation.
     * @param {Record<string, any>} arc Native arc.
     * @returns {{ x: number, y: number }[]} Exact bound-critical points.
     */
    static extrema(arc) {
        const course = GerberArcSampler.#course(arc)
        const { centerX, centerY, radius, start, sweep } = course
        const points = [
            { x: course.x1, y: course.y1 },
            { x: course.x2, y: course.y2 }
        ]
        if (!(radius > 0)) return points
        for (const angle of [0, Math.PI / 2, Math.PI, (Math.PI * 3) / 2]) {
            if (!GerberArcSampler.#containsAngle(start, sweep, angle)) continue
            points.push({
                x: centerX + Math.cos(angle) * radius,
                y: centerY + Math.sin(angle) * radius
            })
        }
        return points
    }

    /**
     * Cuts one Gerber arc into equal arcs that turn no further than an angle.
     * @param {Record<string, any>} arc Native arc.
     * @param {number} maxSweep Largest angle of one piece in radians.
     * @returns {Record<string, any>[]} Arcs from the start to the end, or the arc itself when it is short enough.
     */
    static pieces(arc, maxSweep) {
        const course = GerberArcSampler.#course(arc)
        const count = Math.ceil(
            Math.abs(course.sweep) / maxSweep - PIECE_TOLERANCE
        )
        if (count < 2) return [arc]

        let from = { x: course.x1, y: course.y1 }
        return Array.from({ length: count }, (_, index) => {
            const to =
                index === count - 1
                    ? { x: course.x2, y: course.y2 }
                    : GerberArcSampler.#pointAt(course, index + 1, count)
            const piece = {
                ...arc,
                x1: from.x,
                y1: from.y,
                x2: to.x,
                y2: to.y,
                i: course.centerX - from.x,
                j: course.centerY - from.y
            }
            from = to
            return piece
        })
    }

    /**
     * Resolves the circle of an arc and the way along it. An arc that ends
     * where it starts turns once around. Without a radius it does not turn.
     * @param {Record<string, any>} arc Native arc.
     * @returns {{ x1: number, y1: number, x2: number, y2: number, centerX: number, centerY: number, radius: number, start: number, sweep: number }} Ends, circle, start angle, and signed sweep in radians.
     */
    static #course(arc) {
        const x1 = GerberArcSampler.#number(arc?.x1)
        const y1 = GerberArcSampler.#number(arc?.y1)
        const x2 = GerberArcSampler.#number(arc?.x2)
        const y2 = GerberArcSampler.#number(arc?.y2)
        const centerX = x1 + GerberArcSampler.#number(arc?.i)
        const centerY = y1 + GerberArcSampler.#number(arc?.j)
        const radius = Math.hypot(x1 - centerX, y1 - centerY)
        const ends = { x1, y1, x2, y2, centerX, centerY, radius }
        if (!(radius > 0)) return { ...ends, start: 0, sweep: 0 }

        const start = Math.atan2(y1 - centerY, x1 - centerX)
        const end = Math.atan2(y2 - centerY, x2 - centerX)
        let sweep = end - start
        if (arc?.clockwise && sweep >= 0) sweep -= Math.PI * 2
        if (!arc?.clockwise && sweep <= 0) sweep += Math.PI * 2
        return { ...ends, start, sweep }
    }

    /**
     * Returns a point that lies some equal steps along an arc.
     * @param {{ centerX: number, centerY: number, radius: number, start: number, sweep: number }} course Way along the arc.
     * @param {number} step Number of steps from the start.
     * @param {number} steps Number of steps of the whole arc.
     * @returns {{ x: number, y: number }} Point on the circle.
     */
    static #pointAt(course, step, steps) {
        const angle = course.start + (course.sweep * step) / steps
        return {
            x: course.centerX + Math.cos(angle) * course.radius,
            y: course.centerY + Math.sin(angle) * course.radius
        }
    }

    /**
     * Tests whether a cardinal angle lies on a directed sweep.
     * @param {number} start Start angle.
     * @param {number} sweep Signed sweep.
     * @param {number} angle Candidate angle.
     * @returns {boolean} Whether the angle is included.
     */
    static #containsAngle(start, sweep, angle) {
        const full = Math.PI * 2
        const progress =
            sweep < 0
                ? GerberArcSampler.#positiveModulo(start - angle, full)
                : GerberArcSampler.#positiveModulo(angle - start, full)
        return progress <= Math.abs(sweep) + 1e-12
    }

    /**
     * Returns a positive modulo.
     * @param {number} value Input value.
     * @param {number} modulus Positive modulus.
     * @returns {number} Normalized value.
     */
    static #positiveModulo(value, modulus) {
        return ((value % modulus) + modulus) % modulus
    }

    /**
     * Returns a finite number or zero.
     * @param {unknown} value Numeric candidate.
     * @returns {number} Finite value.
     */
    static #number(value) {
        const number = Number(value)
        return Number.isFinite(number) ? number : 0
    }
}

Object.freeze(GerberArcSampler.prototype)
Object.freeze(GerberArcSampler)
