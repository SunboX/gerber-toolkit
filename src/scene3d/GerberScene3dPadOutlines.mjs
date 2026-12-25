import { GerberCircuitJsonCopperImageProjector } from '../convergence/GerberCircuitJsonCopperImageProjector.mjs'

const MILS_PER_MM = 1000 / 25.4
// Share of its box that a shape may leave free and still be a rectangle.
const BOX_TOLERANCE = 1e-6

/**
 * @typedef {object} PadOutline Copper of a flash around the middle of its box.
 * @property {number} width Width of the box in millimeters.
 * @property {number} height Height of the box in millimeters.
 * @property {number[]} offset Distance of the middle from the origin of the flash in millimeters.
 * @property {number[][][][] | null} regions Polygons in mils with the Y axis of the scene, or null for copper that fills its box.
 */

/**
 * Describes flashes of any shape by the outline of their copper. Boards flash
 * the same shape many times, so equal flashes share one outline.
 */
export class GerberScene3dPadOutlines {
    /** @type {Map<string, PadOutline | null>} Outlines by the shape of their flash. */
    #known = new Map()

    /**
     * Returns the outline of a flash. It must not be changed.
     * @param {object} primitive Flash.
     * @returns {PadOutline | null} Null for a flash without an area.
     */
    of(primitive) {
        const key = GerberScene3dPadOutlines.#key(primitive)
        if (!this.#known.has(key)) {
            this.#known.set(
                key,
                GerberScene3dPadOutlines.#outline(
                    GerberScene3dPadOutlines.#image(primitive)
                )
            )
        }
        return this.#known.get(key)
    }

    /**
     * Describes what clear shapes have left of a flash.
     * @param {number[][][][]} rest Polygons in millimeters.
     * @param {{ x: number, y: number }} origin Origin of the flash.
     * @returns {PadOutline | null} Null for an empty rest.
     */
    static ofRest(rest, origin) {
        return GerberScene3dPadOutlines.#outline(
            rest.map((rings) =>
                rings.map((ring) =>
                    ring.map(([x, y]) => [x - origin.x, y - origin.y])
                )
            )
        )
    }

    /**
     * Returns a key that only equal flashes have in common.
     * @param {object} primitive Flash.
     * @returns {string}
     */
    static #key(primitive) {
        return JSON.stringify([
            primitive.shape,
            primitive.diameter,
            primitive.width,
            primitive.height,
            primitive.vertices,
            primitive.rotation,
            primitive.hole,
            primitive.transform,
            primitive.primitives
        ])
    }

    /**
     * Returns the exact image of a flash around its origin.
     * @param {object} primitive Flash.
     * @returns {number[][][][]} Polygons, or none for damaged numbers.
     */
    static #image(primitive) {
        try {
            return GerberCircuitJsonCopperImageProjector.primitiveGeometry({
                ...primitive,
                x: 0,
                y: 0
            })
        } catch {
            return []
        }
    }

    /**
     * Describes an image around the middle of its box.
     * @param {number[][][][]} image Image.
     * @returns {PadOutline | null} Null for an empty image.
     */
    static #outline(image) {
        const corners = image.flatMap(([outline]) => outline)
        if (!corners.length) return null

        const [minX, maxX, minY, maxY] = [0, 1].flatMap((axis) =>
            corners.reduce(
                ([low, high], corner) => [
                    Math.min(low, corner[axis]),
                    Math.max(high, corner[axis])
                ],
                [Infinity, -Infinity]
            )
        )
        const width = maxX - minX
        const height = maxY - minY
        // Rounded, because the middle of a symmetric shape is only nearly zero.
        const offset = [(minX + maxX) / 2, (minY + maxY) / 2].map(
            (value) => Number(value.toFixed(4)) || 0
        )
        return {
            width,
            height,
            offset,
            regions: GerberScene3dPadOutlines.#isBox(image, width, height)
                ? null
                : image.map((rings) =>
                      rings.map((ring) =>
                          GerberScene3dPadOutlines.#ring(ring, offset)
                      )
                  )
        }
    }

    /**
     * Converts a closed ring to scene units without repeating its first corner.
     * @param {number[][]} ring Corners in millimeters.
     * @param {number[]} offset Middle of the box.
     * @returns {number[][]}
     */
    static #ring(ring, [offsetX, offsetY]) {
        const mil = GerberScene3dPadOutlines.#mil
        // The Y axis is mirrored, so the way around too.
        return ring
            .slice(1)
            .reverse()
            .map(([x, y]) => [mil(x - offsetX), mil(offsetY - y)])
    }

    /**
     * Checks whether an image fills its box.
     * @param {number[][][][]} image Image.
     * @param {number} width Width of the box.
     * @param {number} height Height of the box.
     * @returns {boolean}
     */
    static #isBox(image, width, height) {
        if (image.length !== 1 || image[0].length !== 1) return false
        const [ring] = image[0]
        const doubled = ring.slice(1).reduce((sum, [x, y], index) => {
            const [beforeX, beforeY] = ring[index]
            return sum + beforeX * y - x * beforeY
        }, 0)
        return Math.abs(doubled) / 2 >= width * height * (1 - BOX_TOLERANCE)
    }

    /**
     * Converts millimeters to mils. Four decimals are enough to draw an outline
     * and hide the noise of computed corners.
     * @param {number} value Value in millimeters.
     * @returns {number}
     */
    static #mil(value) {
        return Number((value * MILS_PER_MM).toFixed(4)) || 0
    }
}
