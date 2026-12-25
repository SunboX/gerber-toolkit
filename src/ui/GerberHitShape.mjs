import { GerberCircuitJsonCopperImageProjector } from '../convergence/GerberCircuitJsonCopperImageProjector.mjs'
import { GerberArcSampler } from '../core/gerber/GerberArcSampler.mjs'
import { GerberBlockShapes } from '../core/gerber/GerberBlockShapes.mjs'
import { GerberBounds } from '../core/gerber/GerberBounds.mjs'
import { GerberPrimitiveBuilder } from '../core/gerber/GerberPrimitiveBuilder.mjs'

/**
 * Tells whether a point lies on the area that a shape draws. The bounds of
 * turned and round shapes hold much empty space. A click asks few shapes of a
 * board, so everything is worked out only when it is needed.
 */
export class GerberHitShape {
    /** @type {object} */
    #shape
    /** @type {{ x: number, y: number }[] | null} Middle line of a stroke. */
    #course = null
    /** @type {number[][][] | null} Closed borders of an area, also of its holes. */
    #borders = null
    /** @type {{ bounds: GerberBounds, shape: GerberHitShape }[] | null} */
    #parts = null

    /**
     * @param {object} shape Primitive, drill hit, or slot.
     */
    constructor(shape) {
        this.#shape = shape
    }

    /**
     * Returns whether a point lies on the shape or close to it. The point has to
     * lie within the bounds of the shape.
     * @param {number} x Point X.
     * @param {number} y Point Y.
     * @param {number} tolerance Distance that still counts.
     * @returns {boolean}
     */
    touches(x, y, tolerance) {
        const { type, shape } = this.#shape
        if (shape === 'block') return this.#touchesPart(x, y, tolerance)
        // Drill hits have no type.
        return type === 'flash' || type === 'region'
            ? this.#touchesArea(x, y, tolerance)
            : this.#touchesStroke(x, y, tolerance)
    }

    /**
     * Returns whether a point lies on a shape of a flashed block.
     * @param {number} x Point X.
     * @param {number} y Point Y.
     * @param {number} tolerance Distance that still counts.
     * @returns {boolean}
     */
    #touchesPart(x, y, tolerance) {
        this.#parts ??= GerberBlockShapes.of(this.#shape).map(({ placed }) => {
            const bounds = new GerberBounds()
            GerberPrimitiveBuilder.includeBounds(bounds, placed)
            return { bounds, shape: new GerberHitShape(placed) }
        })
        return this.#parts.some(
            ({ bounds, shape }) =>
                x >= bounds.minX - tolerance &&
                x <= bounds.maxX + tolerance &&
                y >= bounds.minY - tolerance &&
                y <= bounds.maxY + tolerance &&
                shape.touches(x, y, tolerance)
        )
    }

    /**
     * Returns whether a point lies on a line, an arc, a slot, or a round hole.
     * @param {number} x Point X.
     * @param {number} y Point Y.
     * @param {number} tolerance Distance that still counts.
     * @returns {boolean}
     */
    #touchesStroke(x, y, tolerance) {
        const { x1, width, diameter } = this.#shape
        this.#course ??=
            x1 === undefined
                ? [this.#shape, this.#shape]
                : GerberArcSampler.points(this.#shape)
        const reach = Number(width ?? diameter ?? 0) / 2 + tolerance
        return this.#course
            .slice(1)
            .some(
                (end, index) =>
                    GerberHitShape.#distance(
                        this.#course[index].x,
                        this.#course[index].y,
                        end.x,
                        end.y,
                        x,
                        y
                    ) <= reach
            )
    }

    /**
     * Returns whether a point lies on a flash or a filled area.
     * @param {number} x Point X.
     * @param {number} y Point Y.
     * @param {number} tolerance Distance that still counts.
     * @returns {boolean} Always true for a shape without a readable area, which only has its bounds.
     */
    #touchesArea(x, y, tolerance) {
        this.#borders ??= GerberHitShape.#bordersOf(this.#shape)
        if (!this.#borders.length) return true

        let isInside = false
        for (const border of this.#borders) {
            let [fromX, fromY] = border.at(-1)
            for (const [toX, toY] of border) {
                if (
                    GerberHitShape.#distance(fromX, fromY, toX, toY, x, y) <=
                    tolerance
                ) {
                    return true
                }
                // A border around the point, or a hole in it, turns the answer.
                if (
                    fromY > y !== toY > y &&
                    x < fromX + ((y - fromY) / (toY - fromY)) * (toX - fromX)
                ) {
                    isInside = !isInside
                }
                fromX = toX
                fromY = toY
            }
        }
        return isInside
    }

    /**
     * Returns the borders of the area that exports of the shape have.
     * @param {object} shape Flash or region.
     * @returns {number[][][]} Borders, or none for damaged numbers.
     */
    static #bordersOf(shape) {
        try {
            return GerberCircuitJsonCopperImageProjector.primitiveGeometry(
                shape
            ).flat()
        } catch {
            return []
        }
    }

    /**
     * Returns the distance of a point from a straight line between two ends.
     * @param {number} fromX Start X.
     * @param {number} fromY Start Y.
     * @param {number} toX End X.
     * @param {number} toY End Y.
     * @param {number} x Point X.
     * @param {number} y Point Y.
     * @returns {number}
     */
    static #distance(fromX, fromY, toX, toY, x, y) {
        const dx = toX - fromX
        const dy = toY - fromY
        const lengthSquared = dx * dx + dy * dy
        const along = lengthSquared
            ? ((x - fromX) * dx + (y - fromY) * dy) / lengthSquared
            : 0
        const part = Math.min(1, Math.max(0, along))
        return Math.hypot(x - fromX - part * dx, y - fromY - part * dy)
    }
}
