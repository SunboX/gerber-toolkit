import { GerberAreaStencil } from '../core/area/GerberAreaStencil.mjs'
import { GerberBounds } from '../core/gerber/GerberBounds.mjs'
import { GerberBoundsIndex } from '../core/gerber/GerberBoundsIndex.mjs'
import { GerberPrimitiveBuilder } from '../core/gerber/GerberPrimitiveBuilder.mjs'
import { GerberScene3dDarkShapes } from './GerberScene3dDarkShapes.mjs'
import { GerberScene3dMiddleLine } from './GerberScene3dMiddleLine.mjs'

/** @typedef {import('./GerberScene3dDarkShapes.mjs').DarkShape} DarkShape */
/** @typedef {import('./GerberScene3dDrillShape.mjs').GerberScene3dDrillShape} DrillShape */
/** @typedef {import('./GerberScene3dDrillShape.mjs').Spot} Spot */
/** @typedef {{ outline: number[][], free: number }} Cover Outline of a pad at a hole, and the radius of its copper around the middle of the hole. */

/** Millimeters of copper next to a hole that count as its rim. */
const RIM = 0.0254
/** Millimeters by which a spot may stand out of the copper that covers it. */
const TOLERANCE = 0.001

/** Knows the copper of one layer around its holes. */
export class GerberScene3dHoleCopper {
    /** @type {DarkShape[]} */
    #shapes
    /** @type {GerberBoundsIndex | null} Flashes of the layer. */
    #flashes = null
    /** @type {GerberBoundsIndex | null} All shapes of the layer. */
    #all = null
    /** @type {Map<DrillShape, Cover[]>} */
    #pads = new Map()
    /** @type {Map<DrillShape, boolean>} */
    #surrounded = new Map()
    /** @type {Map<DarkShape, GerberAreaStencil>} */
    #regions = new Map()

    /**
     * @param {DarkShape[]} shapes Dark shapes of the layer.
     */
    constructor(shapes) {
        this.#shapes = shapes
    }

    /**
     * Tells whether a single flashed pad at a hole covers all spots and
     * everything between them.
     * @param {DrillShape} hole Hole.
     * @param {Spot[]} spots Spots.
     * @returns {boolean}
     */
    covers(hole, spots) {
        const reach = Math.max(
            ...spots.map(
                ({ x, y, radius }) =>
                    Math.hypot(x - hole.x, y - hole.y) + radius
            )
        )
        return this.#padsAt(hole).some(
            ({ outline, free }) =>
                free >= reach - TOLERANCE ||
                GerberScene3dHoleCopper.#depth(outline, spots) >= -TOLERANCE
        )
    }

    /**
     * Tells whether a hole lies in copper with its whole rim.
     * @param {DrillShape} hole Hole.
     * @returns {boolean}
     */
    surrounds(hole) {
        if (!this.#surrounded.has(hole)) {
            this.#surrounded.set(
                hole,
                this.covers(hole, hole.spots(RIM)) || this.#coversRim(hole)
            )
        }
        return this.#surrounded.get(hole)
    }

    /**
     * Measures how deep spots and everything between them lie in an outline.
     * It is the least distance to the line of an edge. That is exact for an
     * outline without notches, and never too much for the others.
     * @param {number[][]} outline Closed ring.
     * @param {Spot[]} spots Spots.
     * @returns {number} Millimeters, below zero where a spot stands out.
     */
    static #depth(outline, spots) {
        const way = GerberScene3dHoleCopper.#way(outline)
        let depth = way ? Infinity : -Infinity
        for (let index = 1; index < outline.length; index += 1) {
            const [fromX, fromY] = outline[index - 1]
            const runX = way * (outline[index][0] - fromX)
            const runY = way * (outline[index][1] - fromY)
            const length = Math.hypot(runX, runY)
            if (!length) continue
            for (const { x, y, radius } of spots) {
                const inside = runX * (y - fromY) - runY * (x - fromX)
                depth = Math.min(depth, inside / length - radius)
            }
        }
        return depth
    }

    /**
     * Tells whether a whole stroke covers spots and everything between them.
     * @param {DarkShape} entry Shape.
     * @param {Spot[]} spots Spots.
     * @returns {boolean} False also for shapes of which this is not known.
     */
    static #strokeHolds({ placed, rest }, spots) {
        // The middle between two spots may lie beside an arc.
        const isKnown =
            !rest &&
            (placed.type === 'line' ||
                (placed.type === 'arc' && spots.length === 1))
        if (!isKnown) return false

        const middle = GerberScene3dMiddleLine.of(placed)
        return spots.every(
            (spot) =>
                GerberScene3dMiddleLine.distance(middle, [spot]) +
                    spot.radius <=
                placed.width / 2
        )
    }

    /**
     * Compares the rim of a hole with all copper of the layer.
     * @param {DrillShape} hole Hole.
     * @returns {boolean}
     */
    #coversRim(hole) {
        this.#all ??= GerberScene3dHoleCopper.#index(this.#shapes)
        const reach = hole.reach + RIM
        const near = this.#all
            .near({
                minX: hole.x - reach,
                minY: hole.y - reach,
                maxX: hole.x + reach,
                maxY: hole.y + reach
            })
            .map(({ entry }) => entry)
        const spots = hole.spots(RIM)
        const holdsRim = (entry) =>
            GerberScene3dHoleCopper.#strokeHolds(entry, spots)
        if (near.some(holdsRim)) return true

        const isRegion = ({ placed }) => placed.type === 'region'
        const { outside } = GerberAreaStencil.splitBy(
            [[hole.ring(RIM).reverse(), hole.ring()]],
            near.filter(isRegion).map((entry) => this.#region(entry)),
            near
                .filter((entry) => !isRegion(entry))
                .flatMap(GerberScene3dHoleCopper.#image)
        )
        return !outside.some((polygon) =>
            GerberScene3dDarkShapes.isWider(polygon, RIM / 2)
        )
    }

    /**
     * Returns the flashed pads at a hole. A pad may have a gap where the hole
     * is, as the pads of some libraries do.
     * @param {DrillShape} hole Hole.
     * @returns {Cover[]}
     */
    #padsAt(hole) {
        if (!this.#pads.has(hole)) {
            this.#flashes ??= GerberScene3dHoleCopper.#index(
                this.#shapes.filter(({ placed }) => placed.type === 'flash')
            )
            const { x, y } = hole
            const bounds = { minX: x, minY: y, maxX: x, maxY: y }
            const isInHole = ([cornerX, cornerY]) =>
                Math.hypot(cornerX - x, cornerY - y) <= hole.reach + TOLERANCE
            const covers = this.#flashes
                .near(bounds)
                .flatMap(({ entry }) => GerberScene3dHoleCopper.#image(entry))
                .filter(([, ...gaps]) =>
                    gaps.every((gap) => gap.every(isInHole))
                )
                .map(([outline]) => ({
                    outline,
                    free: GerberScene3dHoleCopper.#depth(outline, [
                        { x, y, radius: 0 }
                    ])
                }))
            this.#pads.set(hole, covers)
        }
        return this.#pads.get(hole)
    }

    /**
     * Prepares a region for comparisons with many holes. It can be as large as
     * the board.
     * @param {DarkShape} entry Region.
     * @returns {GerberAreaStencil}
     */
    #region(entry) {
        if (!this.#regions.has(entry)) {
            this.#regions.set(
                entry,
                new GerberAreaStencil(GerberScene3dHoleCopper.#image(entry))
            )
        }
        return this.#regions.get(entry)
    }

    /**
     * Sorts shapes by their place.
     * @param {DarkShape[]} shapes Shapes.
     * @returns {GerberBoundsIndex} Index with an entry for every shape.
     */
    static #index(shapes) {
        return new GerberBoundsIndex(
            shapes.map((entry) => {
                const { minX, minY, maxX, maxY } =
                    GerberScene3dHoleCopper.#bounds(entry.placed)
                return { entry, minX, minY, maxX, maxY }
            })
        )
    }

    /**
     * Returns the bounds of a shape.
     * @param {object} placed Shape.
     * @returns {GerberBounds}
     */
    static #bounds(placed) {
        const bounds = new GerberBounds()
        GerberPrimitiveBuilder.includeBounds(bounds, placed)
        return bounds
    }

    /**
     * Tells which way a ring runs.
     * @param {number[][]} ring Closed ring.
     * @returns {number} 1 for counterclockwise, -1 for clockwise, 0 for a ring without an area.
     */
    static #way(ring) {
        let doubled = 0
        for (let index = 1; index < ring.length; index += 1) {
            const [x1, y1] = ring[index - 1]
            const [x2, y2] = ring[index]
            doubled += x1 * y2 - x2 * y1
        }
        return Math.sign(doubled)
    }

    /**
     * Returns the polygons that a shape shows.
     * @param {DarkShape} entry Shape.
     * @returns {number[][][][]} Polygons in millimeters.
     */
    static #image({ placed, rest }) {
        return rest || GerberScene3dDarkShapes.image(placed)
    }
}
