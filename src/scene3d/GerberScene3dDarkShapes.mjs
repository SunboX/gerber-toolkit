import { GerberCircuitJsonCopperImageProjector } from '../convergence/GerberCircuitJsonCopperImageProjector.mjs'
import { GerberCircuitJsonMacroImages } from '../convergence/GerberCircuitJsonMacroImages.mjs'
import { GerberAreaGrid } from '../core/area/GerberAreaGrid.mjs'
import { GerberAreaStencil } from '../core/area/GerberAreaStencil.mjs'
import { GerberBlockShapes } from '../core/gerber/GerberBlockShapes.mjs'
import { GerberBoundsIndex } from '../core/gerber/GerberBoundsIndex.mjs'

/**
 * Width in millimeters up to which a strip counts as rounding, both when it is
 * all that is missing and when it is all that is left.
 */
const STRIP = 0.001
/** Cutting with joined shapes takes as long as comparing this many corners. */
const JOINED_COST = 1000
/** Share of the corners near a shape that joining them leaves. */
const JOINED_SHARE = 1 / 8
/** Joining a corner takes as long as comparing this many. */
const JOINING_COST = 4

/**
 * @typedef {object} DarkShape Dark shape of a layer.
 * @property {object} shape Shape as the file or its block holds it.
 * @property {object} placed Shape as the layer shows it.
 * @property {number[][][][] | null} rest Polygons in millimeters that later clear shapes leave of it, or null for a whole shape.
 */

/**
 * @typedef {object} ImagedShape Shape that is compared with others.
 * @property {number[][][][]} image Polygons in millimeters.
 * @property {number} corners Number of their corners.
 * @property {number} place Place among the clear shapes of the layer.
 * @property {number} minX Bounds.
 * @property {number} minY Bounds.
 * @property {number} maxX Bounds.
 * @property {number} maxY Bounds.
 */

/**
 * Lists what the dark shapes of a layer show. A Gerber file exposes one shape
 * after the other. A clear shape therefore cuts all dark shapes before it, and
 * none of those that come after it.
 */
export class GerberScene3dDarkShapes {
    /** @type {ImagedShape[]} Clear shapes in the order of the file. */
    #clear
    /** @type {GerberBoundsIndex} */
    #index
    /** @type {Map<number, GerberAreaStencil>} Joined clear shapes by the place of the first one. */
    #groups = new Map()
    /** Comparisons of corners that joined shapes would have saved so far. */
    #lost = 0

    /**
     * @param {object[]} clear Clear shapes of a layer in the order of the file.
     */
    constructor(clear) {
        this.#clear = clear.map(GerberScene3dDarkShapes.#imaged)
        this.#index = new GerberBoundsIndex(this.#clear)
    }

    /**
     * Lists the dark shapes of a layer in the order of the file. Shapes of
     * which nothing is left are missing.
     * @param {object[] | undefined} primitives Shapes of the layer.
     * @returns {DarkShape[]}
     */
    static of(primitives) {
        const shapes = (primitives || []).flatMap((primitive) =>
            primitive?.shape === 'block'
                ? GerberBlockShapes.of(primitive)
                : [{ shape: primitive, placed: primitive }]
        )
        const isClear = ({ placed }) => placed?.polarity === 'clear'
        return GerberCircuitJsonMacroImages.during(() => {
            const layer = new GerberScene3dDarkShapes(
                shapes.filter(isClear).map(({ placed }) => placed)
            )
            let next = 0
            return shapes.flatMap((entry) => {
                if (isClear(entry)) {
                    next += 1
                    return []
                }
                const rest = layer.#rest(entry.placed, next)
                return rest?.length === 0 ? [] : [{ ...entry, rest }]
            })
        })
    }

    /**
     * Returns the polygons that a shape covers.
     * @param {object} placed Shape as the layer shows it.
     * @returns {number[][][][]} Polygons in millimeters, none for damaged numbers.
     */
    static image(placed) {
        return GerberScene3dDarkShapes.#imaged(placed).image.filter(
            GerberScene3dDarkShapes.isVisible
        )
    }

    /**
     * Cuts the later clear shapes out of a dark one.
     * @param {object} placed Dark shape.
     * @param {number} next Place of the first clear shape after it.
     * @returns {number[][][][] | null} Rest, or null for a whole shape.
     */
    #rest(placed, next) {
        if (next === this.#clear.length) return null
        const dark = GerberScene3dDarkShapes.#imaged(placed)
        const near = this.#index.near(dark).filter(({ place }) => place >= next)
        const reached = near.filter((clear) =>
            GerberScene3dDarkShapes.#reaches(clear, placed)
        )
        if (!reached.length) return null

        const { inside, outside } = this.#prefersGroups(near, reached)
            ? GerberAreaStencil.splitBy(
                  dark.image,
                  this.#groupsNear(near, next)
              )
            : GerberAreaStencil.splitBy(
                  dark.image,
                  [],
                  reached.flatMap(({ image }) => image)
              )
        return inside.some(GerberScene3dDarkShapes.isVisible)
            ? outside.filter(GerberScene3dDarkShapes.isVisible)
            : null
    }

    /**
     * Decides whether joined clear shapes cut a dark one. Joining them takes a
     * while, which pays off once it would have saved as much.
     * @param {ImagedShape[]} near Clear shapes in the box of the dark one.
     * @param {ImagedShape[]} reached Those of them that may touch it.
     * @returns {boolean}
     */
    #prefersGroups(near, reached) {
        const count = GerberScene3dDarkShapes.#countCorners
        const saved = count(reached) - JOINED_COST - count(near) * JOINED_SHARE
        if (saved <= 0) return false
        this.#lost += saved
        return this.#lost > count(this.#clear) * JOINING_COST
    }

    /**
     * Returns the clear shapes from a place on in groups. Groups grow with
     * their place, so that few of them hold all shapes from any place on.
     * @param {ImagedShape[]} near Clear shapes in the box of the dark one.
     * @param {number} next Place of the first clear shape.
     * @returns {GerberAreaStencil[]} Groups with one of the near shapes.
     */
    #groupsNear(near, next) {
        const count = this.#clear.length
        const groups = []
        for (let start = next, end; start < count; start = end) {
            // The largest power of two that divides the place.
            end = Math.min(start + (start & -start || count), count)
            if (!near.some(({ place }) => place >= start && place < end)) {
                continue
            }
            if (!this.#groups.has(start)) {
                const shapes = this.#clear.slice(start, end)
                this.#groups.set(
                    start,
                    new GerberAreaStencil(shapes.flatMap(({ image }) => image))
                )
            }
            groups.push(this.#groups.get(start))
        }
        return groups
    }

    /**
     * Counts the corners of shapes.
     * @param {ImagedShape[]} shapes Shapes.
     * @returns {number}
     */
    static #countCorners(shapes) {
        return shapes.reduce((sum, { corners }) => sum + corners, 0)
    }

    /**
     * Tells whether the box of a clear shape reaches a dark one. A long slanted
     * stroke is thin, but many shapes beside it lie in its own box.
     * @param {ImagedShape} clear Clear shape whose box touches that of the dark one.
     * @param {object} dark Dark shape.
     * @returns {boolean}
     */
    static #reaches({ minX, minY, maxX, maxY }, dark) {
        if (dark.type !== 'line') return true
        const runX = dark.x2 - dark.x1
        const runY = dark.y2 - dark.y1
        const toX = (minX + maxX) / 2 - dark.x1
        const toY = (minY + maxY) / 2 - dark.y1
        // Both sides are distances across the stroke, times its length.
        return (
            2 * Math.abs(toX * runY - toY * runX) <=
            (maxX - minX) * Math.abs(runY) +
                (maxY - minY) * Math.abs(runX) +
                dark.width * Math.hypot(runX, runY)
        )
    }

    /**
     * Prepares a shape for a comparison with others.
     * @param {object} placed Shape.
     * @param {number} [place] Place among the clear shapes.
     * @returns {ImagedShape} The image is empty for a shape without an area.
     */
    static #imaged(placed, place) {
        let image = []
        let box = null
        try {
            image =
                GerberCircuitJsonCopperImageProjector.primitiveGeometry(placed)
            box = GerberAreaGrid.bounds(image)
        } catch {
            // Damaged numbers show nothing.
        }
        const { units } = GerberAreaGrid
        return {
            image: box ? image : [],
            corners: image.flat().reduce((sum, ring) => sum + ring.length, 0),
            place,
            minX: box?.left / units,
            minY: box?.bottom / units,
            maxX: box?.right / units,
            maxY: box?.top / units
        }
    }

    /**
     * Tells whether a polygon is more than a strip that rounding has left.
     * @param {number[][][]} polygon Polygon.
     * @returns {boolean}
     */
    static isVisible(polygon) {
        return GerberScene3dDarkShapes.isWider(polygon, STRIP)
    }

    /**
     * Tells whether a polygon is wider than a strip.
     * @param {number[][][]} polygon Polygon.
     * @param {number} width Width of the strip in millimeters.
     * @returns {boolean}
     */
    static isWider(polygon, width) {
        let area = 0
        let length = 0
        polygon.forEach((ring, index) => {
            let doubled = 0
            for (let corner = 1; corner < ring.length; corner += 1) {
                const [x1, y1] = ring[corner - 1]
                const [x2, y2] = ring[corner]
                doubled += x1 * y2 - x2 * y1
                length += Math.hypot(x2 - x1, y2 - y1)
            }
            // The first ring is the outline, the others are holes.
            area += ((index ? -1 : 1) * Math.abs(doubled)) / 2
        })
        return 2 * area > width * length
    }
}
