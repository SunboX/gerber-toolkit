import { GerberAreaArithmetic } from './GerberAreaArithmetic.mjs'
import { GerberAreaEdges } from './GerberAreaEdges.mjs'
import { GerberAreaMemory } from './GerberAreaMemory.mjs'

// So few edges of one point are sorted by insertion.
const SMALL_FAN = 12
// An edge is looked for this far from the place where it got on the line.
const NEARBY = 24
// So few edges on the line are moved one by one.
const SHORT_WAY = 64

// Rules for the windings of an area.
const ENCLOSED = 0
const COVERED = 1
const LEFT = 2
const SHARED = 3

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
    /** @type {number} Number of points. */
    pointCount = 0
    /** @type {number} Number of edges. */
    count = 0
    /** @type {Int32Array} Left end of every edge. */
    from
    /** @type {Int32Array} Right end of every edge. */
    to
    /** @type {Int8Array} 1 with the area above the edge, -1 below, 0 no border. */
    border
    /** @type {Int32Array} A border edge around the place below every edge, or -1. */
    lower
    /** @type {Int32Array} Border edge that follows with the area on the left. */
    next
    #first
    #subject
    #clip
    #aboveSubject
    #aboveClip
    // Number of edges that end at every point.
    #ending
    #isUncut

    /** @param {import('./GerberAreaMesh.mjs').GerberAreaMesh} mesh Sorted points and split edges. The mesh must not be used any more. */
    constructor(mesh) {
        this.pointCount = mesh.pointCount
        this.#isUncut = mesh.isUncut
        this.x = mesh.x
        this.y = mesh.y
        this.#index(mesh)
        mesh.dissolve()
        this.border = GerberAreaMemory.take(Int8Array, this.count)
        this.lower = GerberAreaMemory.take(Int32Array, this.count)
        this.next = GerberAreaMemory.take(Int32Array, this.count)
        this.#aboveSubject = GerberAreaMemory.take(Int32Array, this.count)
        this.#aboveClip = GerberAreaMemory.take(Int32Array, this.count)
    }

    /**
     * Gives all lists back. The sweep must not be used any more.
     * @returns {void}
     */
    release() {
        GerberAreaMemory.give(
            this.x,
            this.y,
            this.from,
            this.to,
            this.border,
            this.lower,
            this.next,
            this.#first,
            this.#subject,
            this.#clip,
            this.#aboveSubject,
            this.#aboveClip,
            this.#ending
        )
        this.x = this.y = this.from = this.to = this.border = null
        this.lower = this.next = null
    }

    /** @returns {number} Rule for places that the subject runs around. */
    static get ENCLOSED() {
        return ENCLOSED
    }

    /** @returns {number} Rule for places that the subject covers. */
    static get COVERED() {
        return COVERED
    }

    /** @returns {number} Rule for places that only the subject covers. */
    static get LEFT() {
        return LEFT
    }

    /** @returns {number} Rule for places that subject and clip cover. */
    static get SHARED() {
        return SHARED
    }

    /**
     * Marks the border of an area. The same edges can be used for one area
     * after the other.
     * @param {number} rule Rule that tells which windings belong to the area.
     * @returns {GerberAreaSweep} This sweep.
     */
    mark(rule) {
        this.border.fill(0, 0, this.count)
        this.#sweep(rule)
        return this
    }

    /**
     * Returns the border as edges with the area on the left of each.
     * @returns {GerberAreaEdges} Border with a winding of one inside.
     */
    outline() {
        const { border, count, from, to, x, y } = this
        let size = 0
        for (let edge = 0; edge < count; edge += 1) {
            if (border[edge]) size += 1
        }
        const result = new GerberAreaEdges(size)
        for (let edge = 0; edge < count; edge += 1) {
            if (!border[edge]) continue
            result.add(
                x[from[edge]],
                y[from[edge]],
                x[to[edge]],
                y[to[edge]],
                border[edge],
                0
            )
        }
        if (this.#isUncut) result.settled = result.count
        return result
    }

    /**
     * Tells whether a place belongs to an area.
     * @param {number} rule Rule of the area.
     * @param {number} subject Subject winding.
     * @param {number} clip Clip winding.
     * @returns {boolean} Whether the windings follow the rule.
     */
    static #holds(rule, subject, clip) {
        if (rule === ENCLOSED) return subject !== 0
        return (
            subject > 0 && (rule === COVERED || clip > 0 === (rule === SHARED))
        )
    }

    /**
     * Numbers edges in sweep order and joins equal ones.
     * @param {import('./GerberAreaMesh.mjs').GerberAreaMesh} mesh Sorted points and split edges.
     * @returns {void}
     */
    #index(mesh) {
        const { count, from, pointCount, to } = mesh
        const first = GerberAreaMemory.takeCleared(Int32Array, pointCount + 1)
        const ending = GerberAreaMemory.takeCleared(Int32Array, pointCount)
        for (let edge = 0; edge < count; edge += 1) first[from[edge]] += 1
        let place = 0
        for (let point = 0; point <= pointCount; point += 1) {
            place += first[point]
            first[point] = place
        }
        const sortedFrom = GerberAreaMemory.take(Int32Array, count)
        const sortedTo = GerberAreaMemory.take(Int32Array, count)
        const subject = GerberAreaMemory.take(Int32Array, count)
        const clip = GerberAreaMemory.take(Int32Array, count)
        // Filling the lists from their ends leaves the places they begin at.
        for (let edge = count - 1; edge >= 0; edge -= 1) {
            const point = from[edge]
            const target = first[point] - 1
            first[point] = target
            sortedTo[target] = to[edge]
            subject[target] = mesh.subject[edge]
            clip[target] = mesh.clip[edge]
        }
        this.#first = first
        this.from = sortedFrom
        this.to = sortedTo
        this.#subject = subject
        this.#clip = clip
        this.#ending = ending
        let kept = 0
        for (let point = 0; point < pointCount; point += 1) {
            const begin = first[point]
            const end = first[point + 1]
            first[point] = kept
            if (end - begin > 1) this.#sortFan(point, begin, end)
            for (let edge = begin; edge < end; ) {
                const target = sortedTo[edge]
                let subjectSum = subject[edge]
                let clipSum = clip[edge]
                edge += 1
                while (edge < end && sortedTo[edge] === target) {
                    subjectSum += subject[edge]
                    clipSum += clip[edge]
                    edge += 1
                }
                // An edge whose windings cancel each other has no effect.
                if (!subjectSum && !clipSum) continue
                sortedFrom[kept] = point
                sortedTo[kept] = target
                subject[kept] = subjectSum
                clip[kept] = clipSum
                ending[target] += 1
                kept += 1
            }
        }
        first[pointCount] = kept
        this.count = kept
    }

    /**
     * Sorts the edges that start at one point from bottom to top.
     * @param {number} point Common start.
     * @param {number} begin First edge.
     * @param {number} end Edge after the last one.
     * @returns {void}
     */
    #sortFan(point, begin, end) {
        const { to, x, y } = this
        const subject = this.#subject
        const clip = this.#clip
        const startX = x[point]
        const startY = y[point]
        const compare = (first, second) =>
            GerberAreaArithmetic.side(
                startX,
                startY,
                x[second],
                y[second],
                x[first],
                y[first]
            )
        if (end - begin > SMALL_FAN) {
            const fan = Array.from({ length: end - begin }, (_, index) => ({
                clip: clip[begin + index],
                subject: subject[begin + index],
                to: to[begin + index]
            })).sort((first, second) => compare(first.to, second.to))
            fan.forEach((edge, index) => {
                to[begin + index] = edge.to
                subject[begin + index] = edge.subject
                clip[begin + index] = edge.clip
            })
            return
        }
        for (let index = begin + 1; index < end; index += 1) {
            const target = to[index]
            const subjectWinding = subject[index]
            const clipWinding = clip[index]
            let place = index
            while (place > begin && compare(to[place - 1], target) > 0) {
                to[place] = to[place - 1]
                subject[place] = subject[place - 1]
                clip[place] = clip[place - 1]
                place -= 1
            }
            to[place] = target
            subject[place] = subjectWinding
            clip[place] = clipWinding
        }
    }

    /**
     * Moves the line over all points.
     * @param {number} rule Rule of the area.
     * @returns {void}
     */
    #sweep(rule) {
        const { border, count, lower, to } = this
        const first = this.#first
        const ending = this.#ending
        const subject = this.#subject
        const clip = this.#clip
        const aboveSubject = this.#aboveSubject
        const aboveClip = this.#aboveClip
        const points = this.pointCount
        // An edge on the line that ends at every point, and the place at which
        // every edge got on the line.
        const arriving = GerberAreaMemory.take(Int32Array, points)
        const places = GerberAreaMemory.take(Int32Array, count)
        let line = GerberAreaMemory.take(Int32Array, 1)
        let length = 0
        for (let point = 0; point < points; point += 1) {
            const begin = first[point]
            const end = first[point + 1]
            const added = end - begin
            const removed = ending[point]
            if (!added && !removed) continue
            let place = 0
            let subjectWinding = 0
            let clipWinding = 0
            let below = -1
            if (removed) {
                // What lies below the point also lies below the lowest edge
                // that ends there.
                const known = arriving[point]
                place = this.#findOnLine(
                    line,
                    length,
                    known,
                    places[known],
                    point
                )
                while (place && to[line[place - 1]] === point) place -= 1
                const edge = line[place]
                subjectWinding = aboveSubject[edge] - subject[edge]
                clipWinding = aboveClip[edge] - clip[edge]
                below = lower[edge]
            } else {
                place = this.#placeOnLine(line, length, point)
                if (place) {
                    const edge = line[place - 1]
                    subjectWinding = aboveSubject[edge]
                    clipWinding = aboveClip[edge]
                    below = border[edge] ? edge : lower[edge]
                }
            }
            let inside = GerberAreaSweep.#holds(
                rule,
                subjectWinding,
                clipWinding
            )
            let hasBorder = false
            for (let edge = begin; edge < end; edge += 1) {
                subjectWinding += subject[edge]
                clipWinding += clip[edge]
                aboveSubject[edge] = subjectWinding
                aboveClip[edge] = clipWinding
                lower[edge] = below
                const above = GerberAreaSweep.#holds(
                    rule,
                    subjectWinding,
                    clipWinding
                )
                if (above === inside) continue
                border[edge] = above ? 1 : -1
                below = edge
                inside = above
                hasBorder = true
            }
            for (
                let index = place;
                !hasBorder && index < place + removed;
                index += 1
            ) {
                if (border[line[index]]) hasBorder = true
            }
            if (hasBorder) this.#connect(line, place, removed, begin, end)
            const grown = length + added - removed
            if (grown > line.length) {
                line = GerberAreaMemory.grow(line, grown)
            }
            if (added !== removed) {
                GerberAreaSweep.#moveRest(
                    line,
                    place + removed,
                    length,
                    place + added
                )
            }
            for (let edge = begin; edge < end; edge += 1) {
                const at = place + edge - begin
                line[at] = edge
                places[edge] = at
                arriving[to[edge]] = edge
            }
            length = grown
        }
        GerberAreaMemory.give(arriving, places, line)
    }

    /**
     * Moves the upper edges on the line to another place.
     * @param {Int32Array} line Edges on the line from bottom to top.
     * @param {number} start First place to move.
     * @param {number} end Place after the last edge.
     * @param {number} target New first place.
     * @returns {void}
     */
    static #moveRest(line, start, end, target) {
        if (end - start > SHORT_WAY) {
            line.copyWithin(target, start, end)
        } else if (target < start) {
            const way = start - target
            for (let place = start; place < end; place += 1) {
                line[place - way] = line[place]
            }
        } else {
            const way = target - start
            for (let place = end - 1; place >= start; place -= 1) {
                line[place + way] = line[place]
            }
        }
    }

    /**
     * Finds an edge that ends at a point on the line. Few edges come and go
     * below an edge while it is on the line, so it mostly is where it was.
     * @param {Int32Array} line Edges on the line from bottom to top.
     * @param {number} length Number of edges on the line.
     * @param {number} edge Edge.
     * @param {number} known Place at which it got on the line.
     * @param {number} point Point at which it ends.
     * @returns {number} Place of this edge or of another one that ends there.
     */
    #findOnLine(line, length, edge, known, point) {
        if (known < length && line[known] === edge) return known
        for (let way = 1; way <= NEARBY; way += 1) {
            const under = known - way
            if (under >= 0 && under < length && line[under] === edge) {
                return under
            }
            const over = known + way
            if (over < length && line[over] === edge) return over
        }
        return this.#placeOnLine(line, length, point)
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
        const pointX = x[point]
        const pointY = y[point]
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
                pointX,
                pointY
            )
            if (side > 0) low = middle + 1
            else high = middle
        }
        return low
    }

    /**
     * Connects the border at one point. Around a point the area starts and
     * ends in turn, so an arriving border edge goes on with the border edge
     * clockwise next to it. The area between them lies on the left of both.
     * @param {Int32Array} line Edges on the line from bottom to top.
     * @param {number} place Place of the point on the line.
     * @param {number} removed Number of edges that end at the point.
     * @param {number} begin First starting edge.
     * @param {number} end Edge after the last starting one.
     * @returns {void}
     */
    #connect(line, place, removed, begin, end) {
        const { border, next } = this
        // Counterclockwise: starting edges upwards, then ending edges downwards.
        let previous = -1
        let waiting = -1
        for (let edge = begin; edge < end; edge += 1) {
            if (!border[edge]) continue
            if (border[edge] < 0) {
                if (previous < 0) waiting = edge
                else next[edge] = previous
            }
            previous = edge
        }
        for (let index = place + removed - 1; index >= place; index -= 1) {
            const edge = line[index]
            if (!border[edge]) continue
            if (border[edge] > 0) {
                if (previous < 0) waiting = edge
                else next[edge] = previous
            }
            previous = edge
        }
        if (waiting >= 0) next[waiting] = previous
    }
}

Object.freeze(GerberAreaSweep.prototype)
Object.freeze(GerberAreaSweep)
