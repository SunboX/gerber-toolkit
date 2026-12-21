/**
 * Splits edges in the plainest possible way: every edge is compared with every
 * other one and with every point, in whole numbers without any rounding. It is
 * far too slow for real layers, but shows what the fast way has to return.
 */
export class PlainNoder {
    /**
     * Splits edges at all crossings and at all points they pass.
     * @param {number[][]} drawn Edges as start X, start Y, end X, end Y.
     * @returns {string[]} Pieces from left to right with their winding.
     */
    static split(drawn) {
        const edges = drawn
            .filter(([ax, ay, bx, by]) => ax !== bx || ay !== by)
            .map((edge) => PlainNoder.#forward(edge))
        const points = new Map()
        const collect = (point) => points.set(String(point), point)
        for (const { start, end } of edges) {
            collect(start)
            collect(end)
        }
        edges.forEach((edge, index) => {
            for (const other of edges.slice(index + 1)) {
                const crossing = PlainNoder.#crossing(edge, other)
                if (crossing) collect(crossing)
            }
        })
        return edges.flatMap((edge) =>
            PlainNoder.#pieces(edge, [...points.values()])
        )
    }

    /**
     * Lets an edge run to the right, a vertical one up.
     * @param {number[]} edge Edge in its drawing direction.
     * @returns {{ start: bigint[], end: bigint[], winding: number }} Turned edge.
     */
    static #forward([ax, ay, bx, by]) {
        const first = [BigInt(ax), BigInt(ay)]
        const second = [BigInt(bx), BigInt(by)]
        return ax < bx || (ax === bx && ay < by)
            ? { start: first, end: second, winding: 1 }
            : { start: second, end: first, winding: -1 }
    }

    /**
     * Cuts one edge at the points it passes.
     * @param {{ start: bigint[], end: bigint[], winding: number }} edge Edge.
     * @param {bigint[][]} points All points.
     * @returns {string[]} Pieces from left to right with their winding.
     */
    static #pieces(edge, points) {
        const { start, end, winding } = edge
        const sign = end[1] < start[1] ? -1n : 1n
        const passed = points
            .filter((point) => PlainNoder.#passes(edge, point))
            .sort((first, second) => {
                const order =
                    first[0] - second[0] || (first[1] - second[1]) * sign
                return order < 0n ? -1 : order > 0n ? 1 : 0
            })
        return passed.slice(1).map((to, index) => {
            const from = passed[index]
            const turned = from[0] === to[0] && from[1] > to[1]
            return turned
                ? `${to}>${from}:${-winding}`
                : `${from}>${to}:${winding}`
        })
    }

    /**
     * Tells whether an edge has a place in the square around a point. The
     * square owns its left and its lower side.
     * @param {{ start: bigint[], end: bigint[] }} edge Edge.
     * @param {bigint[]} point Point.
     * @returns {boolean} Whether the edge passes the point.
     */
    static #passes({ start, end }, point) {
        // The part of the edge in the square, as shares of its length.
        let enter = { share: [0n, 1n], owned: true }
        let leave = { share: [1n, 1n], owned: true }
        for (const axis of [0, 1]) {
            const low = 2n * (point[axis] - start[axis]) - 1n
            const run = 2n * (end[axis] - start[axis])
            if (run === 0n) {
                if (low > 0n || low + 2n <= 0n) return false
                continue
            }
            const lower = { share: [low, run], owned: true }
            const upper = { share: [low + 2n, run], owned: false }
            const [from, to] = run > 0n ? [lower, upper] : [upper, lower]
            const later = PlainNoder.#compare(from.share, enter.share)
            if (later > 0) enter = from
            else if (!later && !from.owned) enter = from
            const earlier = PlainNoder.#compare(to.share, leave.share)
            if (earlier < 0) leave = to
            else if (!earlier && !to.owned) leave = to
        }
        const length = PlainNoder.#compare(leave.share, enter.share)
        return length > 0 || (length === 0 && enter.owned && leave.owned)
    }

    /**
     * Returns the rounded crossing of two edges.
     * @param {{ start: bigint[], end: bigint[] }} edge First edge.
     * @param {{ start: bigint[], end: bigint[] }} other Second edge.
     * @returns {bigint[] | null} Crossing, or null when the edges only touch or keep clear.
     */
    static #crossing(edge, other) {
        const isApart = (line, { start, end }) =>
            PlainNoder.#side(line, start) * PlainNoder.#side(line, end) >= 0
        if (isApart(edge, other) || isApart(other, edge)) return null
        const run = edge.end.map((value, axis) => value - edge.start[axis])
        const cross = other.end.map((value, axis) => value - other.start[axis])
        const gap = other.start.map((value, axis) => value - edge.start[axis])
        const across = run[0] * cross[1] - run[1] * cross[0]
        const along = gap[0] * cross[1] - gap[1] * cross[0]
        return edge.start.map((value, axis) =>
            PlainNoder.#floor(
                2n * (value * across + run[axis] * along) + across,
                2n * across
            )
        )
    }

    /**
     * Returns the side of an edge on which a point lies.
     * @param {{ start: bigint[], end: bigint[] }} edge Edge.
     * @param {bigint[]} point Point.
     * @returns {number} 1 on the left, -1 on the right, 0 on the line.
     */
    static #side({ start, end }, point) {
        const side =
            (end[0] - start[0]) * (point[1] - start[1]) -
            (end[1] - start[1]) * (point[0] - start[0])
        return side > 0n ? 1 : side < 0n ? -1 : 0
    }

    /**
     * Compares two fractions.
     * @param {bigint[]} first Numerator and denominator.
     * @param {bigint[]} second Numerator and denominator.
     * @returns {number} Sign of the difference.
     */
    static #compare([first, firstOf], [second, secondOf]) {
        const difference = first * secondOf - second * firstOf
        const isTurned = firstOf < 0n !== secondOf < 0n
        if (difference === 0n) return 0
        return difference > 0n !== isTurned ? 1 : -1
    }

    /**
     * Divides and rounds down.
     * @param {bigint} dividend Dividend.
     * @param {bigint} divisor Divisor.
     * @returns {bigint} Whole number.
     */
    static #floor(dividend, divisor) {
        const quotient = dividend / divisor
        const isBelow = dividend < 0n !== divisor < 0n
        return isBelow && quotient * divisor !== dividend
            ? quotient - 1n
            : quotient
    }
}

Object.freeze(PlainNoder.prototype)
Object.freeze(PlainNoder)
