import { GerberAreaArithmetic } from './GerberAreaArithmetic.mjs'
import { GerberAreaEdges } from './GerberAreaEdges.mjs'

// So few edges of one point are sorted by insertion.
const SMALL_FAN = 12

/**
 * Finds the border of an area. The edges have to be split before, so that they
 * only meet in common ends. A line then moves from left to right over the
 * points and knows for every edge what lies below and above it. The border is
 * made of the edges with the area on exactly one side.
 *
 * Edges are numbered from left to right and at one point from bottom to top,
 * so a smaller number means further left or below.
 */
export class GerberAreaSweep {
    /** @type {Float64Array} Point X in sweep order. */
    x
    /** @type {Float64Array} Point Y in sweep order. */
    y
    /** @type {number} Number of edges. */
    count = 0
    /** @type {Int32Array} Left end of every edge. */
    from
    /** @type {Int32Array} Right end of every edge. */
    to
    /** @type {Int8Array} 1 with the area above the edge, -1 below, 0 no border. */
    border
    /** @type {Int32Array} Next border edge below every edge, or -1. */
    lower
    /** @type {Int32Array} Border edge that follows with the area on the left. */
    next
    #first
    #subject
    #clip
    #aboveSubject
    #aboveClip

    /** @param {import('./GerberAreaMesh.mjs').GerberAreaMesh} mesh Points and split edges. */
    constructor(mesh) {
        this.#index(mesh)
        this.border = new Int8Array(this.count)
        this.lower = new Int32Array(this.count)
        this.next = new Int32Array(this.count)
        this.#aboveSubject = new Int32Array(this.count)
        this.#aboveClip = new Int32Array(this.count)
    }

    /**
     * Marks the border of an area. The same edges can be used for one area
     * after the other.
     * @param {(subject: number, clip: number) => boolean} holds Whether a place with these windings belongs to the area.
     * @returns {GerberAreaSweep} This sweep.
     */
    mark(holds) {
        this.border.fill(0)
        this.#sweep(holds)
        return this
    }

    /**
     * Returns the border as edges with the area on the left of each.
     * @returns {GerberAreaEdges} Border with a winding of one inside.
     */
    outline() {
        const result = new GerberAreaEdges(this.count)
        for (let edge = 0; edge < this.count; edge += 1) {
            if (!this.border[edge]) continue
            result.add(
                this.x[this.from[edge]],
                this.y[this.from[edge]],
                this.x[this.to[edge]],
                this.y[this.to[edge]],
                this.border[edge],
                0
            )
        }
        return result
    }

    /**
     * Numbers points and edges in sweep order and joins equal edges.
     * @param {import('./GerberAreaMesh.mjs').GerberAreaMesh} mesh Points and split edges.
     * @returns {void}
     */
    #index(mesh) {
        const { count, pointCount } = mesh
        const starts = new Int32Array(count)
        const ends = new Int32Array(count)
        const rank = this.#rankPoints(mesh)
        const first = new Int32Array(pointCount + 1)
        for (let edge = 0; edge < count; edge += 1) {
            starts[edge] = rank[mesh.from[edge]]
            ends[edge] = rank[mesh.to[edge]]
            first[starts[edge] + 1] += 1
        }
        for (let point = 0; point < pointCount; point += 1) {
            first[point + 1] += first[point]
        }
        const next = first.slice()
        const order = new Int32Array(count)
        for (let edge = 0; edge < count; edge += 1) {
            order[next[starts[edge]]++] = edge
        }
        this.#first = first
        this.from = new Int32Array(count)
        this.to = new Int32Array(count)
        this.#subject = new Int32Array(count)
        this.#clip = new Int32Array(count)
        for (let point = 0; point < pointCount; point += 1) {
            const begin = first[point]
            const end = first[point + 1]
            first[point] = this.count
            if (end - begin > 1) {
                this.#sortFan(order, begin, end, point, ends)
            }
            for (let index = begin; index < end; index += 1) {
                const edge = order[index]
                this.#join(
                    point,
                    ends[edge],
                    mesh.subject[edge],
                    mesh.clip[edge]
                )
            }
            this.#dropLastWithoutEffect(point)
        }
        first[pointCount] = this.count
    }

    /**
     * Sorts the points from left to right and from bottom to top.
     * @param {import('./GerberAreaMesh.mjs').GerberAreaMesh} mesh Points.
     * @returns {Int32Array} Place of every point in this order.
     */
    #rankPoints({ pointCount: count, x, y }) {
        const order = new Int32Array(count)
        for (let point = 0; point < count; point += 1) order[point] = point
        GerberAreaSweep.#sortBy(order, x)
        for (let begin = 0; begin < count; ) {
            let end = begin + 1
            while (end < count && x[order[end]] === x[order[begin]]) end += 1
            if (end - begin > 1) {
                GerberAreaSweep.#sortBy(order.subarray(begin, end), y)
            }
            begin = end
        }
        const rank = new Int32Array(count)
        this.x = new Float64Array(count)
        this.y = new Float64Array(count)
        for (let place = 0; place < count; place += 1) {
            const point = order[place]
            rank[point] = place
            this.x[place] = x[point]
            this.y[place] = y[point]
        }
        return rank
    }

    /**
     * Sorts numbers of points by one coordinate. Coordinate and list position
     * share one number as long as it stays exact, which sorts much faster than
     * comparing pairs.
     * @param {Int32Array} order Point numbers.
     * @param {Float64Array} values Coordinate of every point.
     * @returns {void}
     */
    static #sortBy(order, values) {
        const count = order.length
        let low = Infinity
        let high = -Infinity
        for (let index = 0; index < count; index += 1) {
            const value = values[order[index]]
            if (value < low) low = value
            if (value > high) high = value
        }
        if ((high - low + 1) * count > Number.MAX_SAFE_INTEGER) {
            order.sort((first, second) => values[first] - values[second])
            return
        }
        const keys = new Float64Array(count)
        for (let index = 0; index < count; index += 1) {
            keys[index] = (values[order[index]] - low) * count + index
        }
        keys.sort()
        const sorted = new Int32Array(count)
        for (let index = 0; index < count; index += 1) {
            sorted[index] = order[keys[index] % count]
        }
        order.set(sorted)
    }

    /**
     * Sorts the edges that start at one point from bottom to top.
     * @param {Int32Array} order Edge list.
     * @param {number} begin First list position.
     * @param {number} end List position after the last edge.
     * @param {number} point Common start.
     * @param {Int32Array} ends End of every edge.
     * @returns {void}
     */
    #sortFan(order, begin, end, point, ends) {
        const compare = (first, second) =>
            GerberAreaArithmetic.side(
                this.x[point],
                this.y[point],
                this.x[ends[second]],
                this.y[ends[second]],
                this.x[ends[first]],
                this.y[ends[first]]
            )
        if (end - begin > SMALL_FAN) {
            order.subarray(begin, end).sort(compare)
            return
        }
        for (let index = begin + 1; index < end; index += 1) {
            const edge = order[index]
            let place = index
            while (place > begin && compare(order[place - 1], edge) > 0) {
                order[place] = order[place - 1]
                place -= 1
            }
            order[place] = edge
        }
    }

    /**
     * Appends one sorted edge or joins it with an equal one before it.
     * @param {number} from Left end.
     * @param {number} to Right end.
     * @param {number} subject Subject winding.
     * @param {number} clip Clip winding.
     * @returns {void}
     */
    #join(from, to, subject, clip) {
        const last = this.count - 1
        if (last >= this.#first[from] && this.to[last] === to) {
            this.#subject[last] += subject
            this.#clip[last] += clip
            return
        }
        this.#dropLastWithoutEffect(from)
        this.from[this.count] = from
        this.to[this.count] = to
        this.#subject[this.count] = subject
        this.#clip[this.count] = clip
        this.count += 1
    }

    /**
     * Drops the last edge of a point when its windings cancel each other.
     * @param {number} point Start of the edge.
     * @returns {void}
     */
    #dropLastWithoutEffect(point) {
        const last = this.count - 1
        if (
            last >= this.#first[point] &&
            !this.#subject[last] &&
            !this.#clip[last]
        ) {
            this.count = last
        }
    }

    /**
     * Moves the line over all points.
     * @param {(subject: number, clip: number) => boolean} holds Area rule.
     * @returns {void}
     */
    #sweep(holds) {
        const points = this.x.length
        const ending = new Int32Array(points)
        for (let edge = 0; edge < this.count; edge += 1) {
            ending[this.to[edge]] += 1
        }
        let line = new Int32Array(64)
        let length = 0
        for (let point = 0; point < points; point += 1) {
            const begin = this.#first[point]
            const added = this.#first[point + 1] - begin
            const removed = ending[point]
            if (!added && !removed) continue
            const place = this.#placeOnLine(line, length, point)
            this.#raise(place ? line[place - 1] : -1, begin, added, holds)
            this.#connect(line, place, removed, begin, added)
            const grown = length + added - removed
            if (grown > line.length) {
                const larger = new Int32Array(grown * 2)
                larger.set(line)
                line = larger
            }
            if (added !== removed) {
                line.copyWithin(place + added, place + removed, length)
            }
            for (let index = 0; index < added; index += 1) {
                line[place + index] = begin + index
            }
            length = grown
        }
    }

    /**
     * Finds the first edge on the line that does not run below a point.
     * @param {Int32Array} line Edges on the line from bottom to top.
     * @param {number} length Number of edges on the line.
     * @param {number} point Point.
     * @returns {number} Place on the line.
     */
    #placeOnLine(line, length, point) {
        const { x, y, from, to } = this
        let low = 0
        let high = length
        while (low < high) {
            const middle = (low + high) >> 1
            const start = from[line[middle]]
            const end = to[line[middle]]
            const side = GerberAreaArithmetic.side(
                x[start],
                y[start],
                x[end],
                y[end],
                x[point],
                y[point]
            )
            if (side > 0) low = middle + 1
            else high = middle
        }
        return low
    }

    /**
     * Follows the windings from the edge below a point up through the edges
     * that start there and marks the border.
     * @param {number} below Edge below the point, or -1.
     * @param {number} begin First starting edge.
     * @param {number} added Number of starting edges.
     * @param {(subject: number, clip: number) => boolean} holds Area rule.
     * @returns {void}
     */
    #raise(below, begin, added, holds) {
        let subject = below < 0 ? 0 : this.#aboveSubject[below]
        let clip = below < 0 ? 0 : this.#aboveClip[below]
        let inside = holds(subject, clip)
        let lower = -1
        if (below >= 0) lower = this.border[below] ? below : this.lower[below]
        for (let edge = begin; edge < begin + added; edge += 1) {
            subject += this.#subject[edge]
            clip += this.#clip[edge]
            this.#aboveSubject[edge] = subject
            this.#aboveClip[edge] = clip
            this.lower[edge] = lower
            const above = holds(subject, clip)
            if (above === inside) continue
            this.border[edge] = above ? 1 : -1
            lower = edge
            inside = above
        }
    }

    /**
     * Connects the border at one point. Around a point the area starts and
     * ends in turn, so an arriving border edge goes on with the border edge
     * clockwise next to it. The area between them lies on the left of both.
     * @param {Int32Array} line Edges on the line from bottom to top.
     * @param {number} place Place of the point on the line.
     * @param {number} removed Number of edges that end at the point.
     * @param {number} begin First starting edge.
     * @param {number} added Number of starting edges.
     * @returns {void}
     */
    #connect(line, place, removed, begin, added) {
        // Counterclockwise: starting edges upwards, then ending edges downwards.
        let previous = -1
        let waiting = -1
        for (let edge = begin; edge < begin + added; edge += 1) {
            const border = this.border[edge]
            if (!border) continue
            if (border < 0) {
                if (previous < 0) waiting = edge
                else this.next[edge] = previous
            }
            previous = edge
        }
        for (let index = place + removed - 1; index >= place; index -= 1) {
            const edge = line[index]
            const border = this.border[edge]
            if (!border) continue
            if (border > 0) {
                if (previous < 0) waiting = edge
                else this.next[edge] = previous
            }
            previous = edge
        }
        if (waiting >= 0) this.next[waiting] = previous
    }
}

Object.freeze(GerberAreaSweep.prototype)
Object.freeze(GerberAreaSweep)
