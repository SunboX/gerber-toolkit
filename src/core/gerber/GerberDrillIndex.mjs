import { GerberBoundsIndex } from './GerberBoundsIndex.mjs'

/**
 * Distance in millimeters up to which a hole belongs to a place. Drill files may
 * round to a thousandth of an inch.
 */
const REACH = 0.0254

/**
 * Finds the hole at a flash. Drill files often state fewer decimals than copper
 * files, so that a hole lies a little beside the middle of its copper.
 */
export class GerberDrillIndex {
    #holes

    /**
     * @param {{ x: number, y: number }[]} drills Holes with their middle in millimeters.
     */
    constructor(drills) {
        this.#holes = new GerberBoundsIndex(
            drills.map((drill) => ({
                drill,
                minX: drill.x - REACH,
                minY: drill.y - REACH,
                maxX: drill.x + REACH,
                maxY: drill.y + REACH
            }))
        )
    }

    /**
     * Returns the hole that lies closest to a place.
     * @param {number} x X in millimeters.
     * @param {number} y Y in millimeters.
     * @param {(drill: object) => boolean} [accepts] Tells whether a hole counts.
     * @returns {object | null} Hole as it was handed over.
     */
    at(x, y, accepts = () => true) {
        let closest = null
        let shortest = Infinity
        for (const { drill } of this.#holes.near({
            minX: x,
            minY: y,
            maxX: x,
            maxY: y
        })) {
            const distance = Math.hypot(drill.x - x, drill.y - y)
            if (distance <= REACH && distance < shortest && accepts(drill)) {
                closest = drill
                shortest = distance
            }
        }
        return closest
    }
}
