import { GerberArcSampler } from '../core/gerber/GerberArcSampler.mjs'

/** Largest gap in millimeters between two strokes that touch. */
const TOUCH_MM = 0.01
/** Rows and columns of the grid on each side of zero. Its keys stay exact. */
const GRID_REACH = 2 ** 25

/**
 * Joins strokes at their ends, in whatever order and direction a file draws
 * them. A stroke is a line, or an arc that turns less than a half circle.
 * @typedef {{ index: number, reversed: boolean }} Step One stroke on a way along several of them.
 */
export class GerberScene3dStrokeLoops {
    /** Strokes in the order of their file. */
    #strokes
    /** Places where strokes end. */
    #places = []
    /** Numbers of the places in every cell of the grid. */
    #cells = new Map()
    /** Places at the start and at the end of every stroke. */
    #ends

    /**
     * Finds the places where strokes meet.
     * @param {Record<string, any>[]} strokes Strokes in the order of their file.
     */
    constructor(strokes) {
        this.#strokes = strokes
        this.#ends = strokes.map(({ x1, y1, x2, y2 }) => [
            this.#place(x1, y1),
            this.#place(x2, y2)
        ])
    }

    /**
     * Joins strokes to closed loops, and those that are left to open chains.
     * A stroke that is drawn twice counts once, and strokes that lead nowhere
     * do not keep a loop open. Where several strokes meet, a loop follows the
     * outermost ones.
     * @param {Record<string, any>[]} strokes Strokes in the order of their file.
     * @returns {{ loops: Record<string, any>[][], chains: Record<string, any>[][] }} Loops and chains in the direction of their first stroke.
     */
    static join(strokes) {
        const joints = new GerberScene3dStrokeLoops(strokes)
        const free = joints.#distinctStrokes()
        const loops = joints.#takeLoops(free)
        const chains = joints.#takeChains(free)
        return {
            loops: loops.map((steps) => joints.#strokesOf(steps)),
            chains: chains.map((steps) => joints.#strokesOf(steps))
        }
    }

    /**
     * Returns the points along connected strokes.
     * @param {Record<string, any>[]} strokes Connected strokes.
     * @returns {{ x: number, y: number }[]} Points from the start to the end.
     */
    static points(strokes) {
        const points = strokes.flatMap((stroke) =>
            stroke.type === 'arc'
                ? GerberArcSampler.points(stroke).slice(0, -1)
                : [{ x: stroke.x1, y: stroke.y1 }]
        )
        const last = strokes.at(-1)
        if (last) points.push({ x: last.x2, y: last.y2 })
        return points
    }

    /**
     * Tells whether strokes end where they start and enclose an area. Those
     * that run forth and back on the same way do not: Their area is not wider
     * than the largest gap.
     * @param {Record<string, any>[]} strokes Connected strokes.
     * @returns {boolean}
     */
    static isLoop(strokes) {
        const points = GerberScene3dStrokeLoops.points(strokes)
        const away = (from, to) => Math.hypot(to.x - from.x, to.y - from.y)
        const length = points.reduce(
            (sum, point, index) =>
                sum + away(points[index - 1] || point, point),
            0
        )
        return (
            away(points[0], points.at(-1)) <= TOUCH_MM &&
            GerberScene3dStrokeLoops.area(strokes) > length * TOUCH_MM
        )
    }

    /**
     * Returns the area that connected strokes enclose. The ends of open ones
     * count as joined.
     * @param {Record<string, any>[]} strokes Connected strokes.
     * @returns {number} Square millimeters.
     */
    static area(strokes) {
        const points = GerberScene3dStrokeLoops.points(strokes)
        let area = 0
        let from = points.at(-1)
        for (const to of points) {
            area += from.x * to.y - to.x * from.y
            from = to
        }
        return Math.abs(area) / 2
    }

    /**
     * Reverses the order and the direction of connected strokes.
     * @param {Record<string, any>[]} strokes Connected strokes.
     * @returns {Record<string, any>[]}
     */
    static reverse(strokes) {
        return strokes.map(GerberScene3dStrokeLoops.#reverseStroke).reverse()
    }

    /**
     * Exchanges the ends of one stroke, and reverses the turn of an arc.
     * @param {Record<string, any>} stroke Stroke.
     * @returns {Record<string, any>}
     */
    static #reverseStroke(stroke) {
        return {
            ...stroke,
            x1: stroke.x2,
            y1: stroke.y2,
            x2: stroke.x1,
            y2: stroke.y1,
            ...(stroke.type === 'arc'
                ? {
                      i: stroke.cx - stroke.x2,
                      j: stroke.cy - stroke.y2,
                      clockwise: !stroke.clockwise
                  }
                : {})
        }
    }

    /**
     * Returns the strokes along a way.
     * @param {Step[]} steps Way.
     * @returns {Record<string, any>[]}
     */
    #strokesOf(steps) {
        return steps.map(({ index, reversed }) =>
            reversed
                ? GerberScene3dStrokeLoops.#reverseStroke(this.#strokes[index])
                : this.#strokes[index]
        )
    }

    /**
     * Returns the number of the place at a point. Points that touch share one.
     * @param {number} x X in millimeters.
     * @param {number} y Y in millimeters.
     * @returns {number}
     */
    #place(x, y) {
        const column = Math.floor(x / TOUCH_MM) + GRID_REACH
        const row = Math.floor(y / TOUCH_MM) + GRID_REACH
        const key = column * GRID_REACH * 2 + row
        let nearest = -1
        let distance = TOUCH_MM
        for (const right of [0, -1, 1]) {
            for (const up of [0, -1, 1]) {
                const cell = key + right * GRID_REACH * 2 + up
                for (const place of this.#cells.get(cell) || []) {
                    const [placeX, placeY] = this.#places[place]
                    const away = Math.hypot(placeX - x, placeY - y)
                    if (away === 0) return place
                    if (away > distance) continue
                    nearest = place
                    distance = away
                }
            }
        }
        if (nearest >= 0) return nearest

        const place = this.#places.push([x, y]) - 1
        const cell = this.#cells.get(key)
        if (cell) cell.push(place)
        else this.#cells.set(key, [place])
        return place
    }

    /**
     * Returns the strokes that lead from one place to another one, each of them
     * once.
     * @returns {Set<number>} Numbers of the strokes in the order of their file.
     */
    #distinctStrokes() {
        const known = new Map()
        const distinct = new Set()
        this.#strokes.forEach((stroke, index) => {
            const [from, to] = this.#ends[index]
            if (from === to) return

            const key =
                Math.min(from, to) * this.#places.length + Math.max(from, to)
            const [x, y] = GerberScene3dStrokeLoops.#middle(stroke)
            const middles = known.get(key) || []
            const isKnown = middles.some(
                ([otherX, otherY]) =>
                    Math.hypot(otherX - x, otherY - y) <= TOUCH_MM
            )
            if (isKnown) return
            middles.push([x, y])
            known.set(key, middles)
            distinct.add(index)
        })
        return distinct
    }

    /**
     * Returns the point halfway along a stroke.
     * @param {Record<string, any>} stroke Stroke.
     * @returns {number[]}
     */
    static #middle({ type, x1, y1, x2, y2, cx, cy, radius }) {
        const x = (x1 + x2) / 2
        const y = (y1 + y2) / 2
        if (type !== 'arc') return [x, y]

        const scale = radius / Math.hypot(x - cx, y - cy)
        return [cx + (x - cx) * scale, cy + (y - cy) * scale]
    }

    /**
     * Takes all closed loops out of the free strokes. Every round finds the
     * outer ones, and the next round those that touched them from inside.
     * @param {Set<number>} free Free strokes.
     * @returns {Step[][]} Loops, sorted by their first strokes.
     */
    #takeLoops(free) {
        const loops = []
        let open = free
        let count = -1
        while (loops.length > count) {
            count = loops.length
            const { rounds, closed } = this.#outerLoops(open)
            for (const loop of rounds) {
                if (
                    !loop.every(({ index }) => closed.has(index)) ||
                    !GerberScene3dStrokeLoops.isLoop(this.#strokesOf(loop))
                ) {
                    continue
                }
                for (const { index } of loop) {
                    closed.delete(index)
                    free.delete(index)
                }
                loops.push(GerberScene3dStrokeLoops.#fromFirst(loop))
            }
            open = closed
        }
        return loops.sort(([left], [right]) => left.index - right.index)
    }

    /**
     * Lets a loop begin with its first stroke, in the direction of that stroke.
     * @param {Step[]} loop Closed way.
     * @returns {Step[]}
     */
    static #fromFirst(loop) {
        const first = loop.reduce(
            (best, { index }, position) =>
                index < loop[best].index ? position : best,
            0
        )
        const steps = [...loop.slice(first), ...loop.slice(0, first)]
        if (!steps[0].reversed) return steps

        const [start, ...others] = steps.map(({ index, reversed }) => ({
            index,
            reversed: !reversed
        }))
        return [start, ...others.reverse()]
    }

    /**
     * Finds the loops around all groups of strokes that hang together.
     * @param {Set<number>} open Strokes.
     * @returns {{ rounds: Step[][], closed: Set<number> }} Loops, and the strokes that belong to loops or connect them.
     */
    #outerLoops(open) {
        const joints = this.#closedJoints(open)
        const closed = new Set()
        const rounds = []
        for (const index of open) {
            const isClosed = joints.get(this.#ends[index][0])?.has(index)
            if (!isClosed || closed.has(index)) continue

            const group = this.#group(index, joints, closed)
            for (const loop of this.#split(this.#walkAround(group, joints))) {
                rounds.push(loop)
            }
        }
        return { rounds, closed }
    }

    /**
     * Lists the strokes at every place, without those that lead nowhere.
     * @param {Set<number>} free Free strokes.
     * @returns {Map<number, Set<number>>} At least two strokes for every place.
     */
    #closedJoints(free) {
        const joints = this.#joints(free)
        const open = [...joints.keys()]
        while (open.length) {
            const place = open.pop()
            const strokes = joints.get(place)
            if (strokes?.size !== 1) continue

            const [index] = strokes
            joints.delete(place)
            const other = this.#ends[index].find((end) => end !== place)
            joints.get(other).delete(index)
            if (!joints.get(other).size) joints.delete(other)
            open.push(other)
        }
        return joints
    }

    /**
     * Lists the strokes at every place.
     * @param {Set<number>} free Free strokes.
     * @returns {Map<number, Set<number>>}
     */
    #joints(free) {
        const joints = new Map()
        for (const index of free) {
            for (const place of this.#ends[index]) {
                const strokes = joints.get(place)
                if (strokes) strokes.add(index)
                else joints.set(place, new Set([index]))
            }
        }
        return joints
    }

    /**
     * Collects all strokes that hang together with one stroke.
     * @param {number} first Stroke.
     * @param {Map<number, Set<number>>} joints Strokes at every place.
     * @param {Set<number>} visited Strokes of all groups, which get those of this one.
     * @returns {number[]}
     */
    #group(first, joints, visited) {
        const group = [first]
        visited.add(first)
        for (const index of group) {
            for (const place of this.#ends[index]) {
                for (const next of joints.get(place)) {
                    if (visited.has(next)) continue
                    visited.add(next)
                    group.push(next)
                }
            }
        }
        return group
    }

    /**
     * Walks once around a group of strokes, against the clock.
     * @param {number[]} group Strokes that hang together.
     * @param {Map<number, Set<number>>} joints Strokes at every place.
     * @returns {Step[]} Closed way. It can meet a place several times.
     */
    #walkAround(group, joints) {
        const orders = new Map()
        const start = this.#leftmostStep(group, joints, orders)
        const steps = []
        let step = start
        do {
            steps.push(step)
            step = this.#nextStep(step, joints, orders)
        } while (step.index !== start.index || step.reversed !== start.reversed)
        return steps
    }

    /**
     * Returns the step at the left edge of a group that runs down along it.
     * @param {number[]} group Strokes that hang together.
     * @param {Map<number, Set<number>>} joints Strokes at every place.
     * @param {Map<number, Step[]>} orders Known steps from places.
     * @returns {Step}
     */
    #leftmostStep(group, joints, orders) {
        let place = this.#ends[group[0]][0]
        let arc = { index: -1, x: Infinity }
        for (const index of group) {
            for (const end of this.#ends[index]) {
                if (this.#places[end][0] < this.#places[place][0]) place = end
            }
            const stroke = this.#strokes[index]
            if (stroke.type !== 'arc') continue
            for (const { x } of GerberArcSampler.extrema(stroke)) {
                if (x < arc.x) arc = { index, x }
            }
        }

        // An arc can reach further than all places where strokes meet.
        return arc.x < this.#places[place][0] - TOUCH_MM
            ? {
                  index: arc.index,
                  reversed: this.#strokes[arc.index].clockwise === true
              }
            : this.#stepsFrom(place, joints, orders)[0]
    }

    /**
     * Returns the step that follows another one on the outside.
     * @param {Step} step Step.
     * @param {Map<number, Set<number>>} joints Strokes at every place.
     * @param {Map<number, Step[]>} orders Known steps from places.
     * @returns {Step}
     */
    #nextStep(step, joints, orders) {
        const steps = this.#stepsFrom(this.#to(step), joints, orders)
        const back = steps.findIndex(({ index }) => index === step.index)
        return steps[(back + 1) % steps.length]
    }

    /**
     * Returns the steps that leave a place, sorted against the clock. The first
     * one follows the direction to the left. Strokes that lie on top of each
     * other have to keep their sides on the whole way, so their order at one
     * end is reversed at the other one.
     * @param {number} place Place.
     * @param {Map<number, Set<number>>} joints Strokes at every place.
     * @param {Map<number, Step[]>} orders Known steps from places, which get those of this one.
     * @returns {Step[]}
     */
    #stepsFrom(place, joints, orders) {
        const known = orders.get(place)
        if (known) return known

        const steps = [...joints.get(place)]
            .map((index) => {
                const reversed = this.#ends[index][0] !== place
                const { angle, length } = this.#direction(index, reversed)
                const side = angle > 0 ? -1 : 1
                return { index, reversed, angle, order: side * length }
            })
            .sort(
                (left, right) =>
                    left.angle - right.angle ||
                    left.order - right.order ||
                    left.index - right.index
            )
        orders.set(place, steps)
        return steps
    }

    /**
     * Returns the direction in which a stroke leaves one of its ends.
     * @param {number} index Stroke.
     * @param {boolean} reversed Whether it is the second end.
     * @returns {{ angle: number, length: number }} Angle in radians, above -π, and how far the stroke is straight.
     */
    #direction(index, reversed) {
        const points = GerberScene3dStrokeLoops.points([this.#strokes[index]])
        const [from, to] = reversed
            ? [points.at(-1), points.at(-2)]
            : [points[0], points[1]]
        const angle = Math.atan2(to.y - from.y, to.x - from.x)
        return {
            angle: angle > -Math.PI ? angle : Math.PI,
            length: Math.hypot(to.x - from.x, to.y - from.y)
        }
    }

    /**
     * Splits a closed way into loops that meet each place once. Strokes that
     * only connect loops are walked forth and back and belong to none.
     * @param {Step[]} way Closed way.
     * @returns {Step[][]}
     */
    #split(way) {
        const loops = []
        const path = []
        const starts = new Map()
        for (const step of way) {
            starts.set(this.#from(step), path.length)
            path.push(step)
            const start = starts.get(this.#to(step))
            if (start === undefined) continue

            const loop = path.splice(start)
            loop.forEach((part) => starts.delete(this.#from(part)))
            if (loop.length > 2 || loop[0].index !== loop[1].index) {
                loops.push(loop)
            }
        }
        return loops
    }

    /**
     * Takes all free strokes and joins those that touch, in the order of their
     * file.
     * @param {Set<number>} free Free strokes.
     * @returns {Step[][]} Open chains.
     */
    #takeChains(free) {
        const joints = this.#joints(free)
        const take = (place) => {
            for (const index of joints.get(place)) {
                joints.get(place).delete(index)
                if (free.delete(index)) return index
            }
            return -1
        }

        const chains = []
        for (const first of free) {
            free.delete(first)
            const tail = [{ index: first, reversed: false }]
            const head = []
            for (;;) {
                const place = this.#to(tail.at(-1))
                const index = take(place)
                if (index < 0) break
                const reversed = this.#ends[index][0] !== place
                tail.push({ index, reversed })
            }
            for (;;) {
                const place = this.#from(head.at(-1) || tail[0])
                const index = take(place)
                if (index < 0) break
                const reversed = this.#ends[index][1] !== place
                head.push({ index, reversed })
            }
            chains.push([...head.reverse(), ...tail])
        }
        return chains
    }

    /**
     * Returns the place where a step starts.
     * @param {Step} step Step.
     * @returns {number}
     */
    #from({ index, reversed }) {
        return this.#ends[index][reversed ? 1 : 0]
    }

    /**
     * Returns the place where a step ends.
     * @param {Step} step Step.
     * @returns {number}
     */
    #to({ index, reversed }) {
        return this.#ends[index][reversed ? 0 : 1]
    }
}
