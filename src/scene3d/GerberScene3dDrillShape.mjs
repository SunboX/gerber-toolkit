/** Sides of a round hole. Viewers cut round holes with as many. */
const CIRCLE_SEGMENTS = 48
/** Sides of each round end of a slot. */
const CAP_SEGMENTS = 12
/**
 * Millimeters by which copper keeps off a hole. A viewer that takes the same
 * hole out again then finds nothing left to cut, even after its rounding.
 */
const CLEARANCE = 0.0002
/** Millimeters by which a pad has to be larger than its hole. */
const LEAST_RIM = 0.0000254

/** @typedef {{ x: number, y: number, radius: number }} Spot Circle in millimeters, or a point with a radius of zero. */

/** A drilled hole or slot as the shape that it takes out of copper. */
export class GerberScene3dDrillShape {
    /** @type {Spot[]} Circles at both ends of a slot, or the one of a round hole. */
    #ends
    #angle

    /**
     * @param {import('./GerberScene3dHoles.mjs').Hole} hole Hole.
     */
    constructor({ x, y, diameter, slotLength, rotationDeg, padSize }) {
        const run = Math.max(slotLength - diameter, 0) / 2
        this.isRound = run === 0
        this.#angle = (rotationDeg * Math.PI) / 180
        const runX = Math.cos(this.#angle) * run
        const runY = Math.sin(this.#angle) * run
        const radius = diameter / 2
        this.#ends = (this.isRound ? [0] : [1, -1]).map((side) => ({
            x: x + side * runX,
            y: y + side * runY,
            radius
        }))
        this.x = x
        this.y = y
        this.diameter = diameter
        /** Radius of the circle around the whole hole. */
        this.reach = radius + run
        /** Whether the pad of the hole is larger than the hole. */
        this.hasPad = padSize / 2 > this.reach + LEAST_RIM
    }

    /**
     * Returns the circles whose hull is the hole.
     * @param {number} [rim] Millimeters by which they are larger.
     * @returns {Spot[]}
     */
    spots(rim = 0) {
        return this.#ends.map(({ x, y, radius }) => ({
            x,
            y,
            radius: radius + rim
        }))
    }

    /**
     * Returns the outline of the hole. It runs clockwise, like that of a hole
     * in an area.
     * @param {number} [rim] Millimeters by which it is larger.
     * @returns {number[][]} Closed ring in millimeters.
     */
    ring(rim = 0) {
        const isSlot = this.#ends.length > 1
        const segments = isSlot ? CAP_SEGMENTS : CIRCLE_SEGMENTS
        const turn = (isSlot ? Math.PI : Math.PI * 2) / segments
        // The sides of a round hole touch its circle from outside.
        const from = isSlot ? this.#angle - Math.PI / 2 : turn / 2
        const stretch = isSlot ? 1 : 1 / Math.cos(turn / 2)
        const ring = this.spots(rim + CLEARANCE).flatMap(
            ({ x, y, radius }, end) =>
                Array.from({ length: segments + 1 }, (_, index) => {
                    const angle = from + end * Math.PI + index * turn
                    return [
                        x + Math.cos(angle) * radius * stretch,
                        y + Math.sin(angle) * radius * stretch
                    ]
                })
        )
        ring[isSlot ? ring.length : ring.length - 1] = [...ring[0]]
        return ring.reverse()
    }
}
