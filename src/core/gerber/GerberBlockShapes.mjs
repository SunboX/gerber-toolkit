import { GerberPrimitiveBuilder } from './GerberPrimitiveBuilder.mjs'

const MIRRORS = ['none', 'x', 'y', 'xy']

/**
 * Lists the shapes of flashed blocks as shapes of their layer. The parser moves
 * them to the place of their block. The block itself states how it mirrors,
 * turns, and scales them, and whether it clears.
 */
export class GerberBlockShapes {
    /**
     * Returns the shapes of a block, also those of the blocks in it.
     * @param {object} block Flash of a block.
     * @returns {{ shape: object, placed: object }[]} Every shape as its block holds it, and as the layer shows it.
     */
    static of(block) {
        return (block?.primitives || []).flatMap((child) =>
            (child?.shape === 'block'
                ? GerberBlockShapes.of(child)
                : [{ shape: child, placed: child }]
            ).map(({ shape, placed }) => ({
                shape,
                placed: GerberBlockShapes.#place(placed, block)
            }))
        )
    }

    /**
     * Returns a shape of a block as the layer shows it.
     * @param {object} shape Shape.
     * @param {object} block Flash of the block.
     * @returns {object}
     */
    static #place(shape, block) {
        const { transform, x, y } = block
        const scale = Math.abs(Number(transform?.scale || 1))
        const move = (point) =>
            GerberPrimitiveBuilder.transformPoint(
                { x: point.x - x, y: point.y - y },
                transform,
                x,
                y
            )
        const placed = {
            ...shape,
            // A block that clears exchanges what clears.
            polarity:
                (shape.polarity === 'clear') === (block.polarity === 'clear')
                    ? 'dark'
                    : 'clear'
        }
        if (shape.type === 'region') {
            return { ...placed, points: (shape.points || []).map(move) }
        }
        if (shape.type === 'line' || shape.type === 'arc') {
            const from = move({ x: shape.x1, y: shape.y1 })
            const to = move({ x: shape.x2, y: shape.y2 })
            return {
                ...GerberBlockShapes.#scaled(placed, scale),
                x1: from.x,
                y1: from.y,
                x2: to.x,
                y2: to.y,
                ...(shape.type === 'arc'
                    ? GerberBlockShapes.#course(shape, transform)
                    : {})
            }
        }
        return {
            ...GerberBlockShapes.#scaled(placed, scale),
            ...move(shape),
            transform: GerberBlockShapes.#joined(shape.transform, transform)
        }
    }

    /**
     * Returns the center of an arc and the way along it.
     * @param {{ i?: number, j?: number, clockwise?: boolean }} arc Arc with its center relative to its start.
     * @param {object} transform What its block does with it.
     * @returns {{ i: number, j: number, clockwise: boolean }}
     */
    static #course({ i, j, clockwise }, transform) {
        const center = GerberPrimitiveBuilder.transformPoint(
            { x: i, y: j },
            transform,
            0,
            0
        )
        return {
            i: center.x,
            j: center.y,
            clockwise:
                Boolean(clockwise) !== GerberBlockShapes.#turnsOver(transform)
        }
    }

    /**
     * Scales the sizes of a stroke or of a standard aperture. The parts of a
     * macro stay as they are, because the transform of its flash scales them.
     * @param {object} shape Shape.
     * @param {number} scale Scale.
     * @returns {object}
     */
    static #scaled(shape, scale) {
        const scaled = { ...shape }
        for (const size of ['width', 'height', 'diameter']) {
            if (scaled[size] !== undefined) scaled[size] *= scale
        }
        if (scaled.hole) {
            scaled.hole = GerberBlockShapes.#scaled(scaled.hole, scale)
        }
        return scaled
    }

    /**
     * Joins what a flash does with its aperture and what its block does with
     * the flash. Both mirror first and turn afterwards.
     * @param {object} inner Transform of the flash.
     * @param {object} outer Transform of the block.
     * @returns {{ mirror: string, rotation: number, scale: number }}
     */
    static #joined(inner, outer) {
        const mirrors = (transform, axis) =>
            String(transform?.mirror || 'none').includes(axis)
        const isMirrored = (axis) =>
            mirrors(inner, axis) !== mirrors(outer, axis)
        const rotation = Number(inner?.rotation || 0)
        return {
            mirror: MIRRORS[
                (isMirrored('x') ? 1 : 0) + (isMirrored('y') ? 2 : 0)
            ],
            rotation:
                Number(outer?.rotation || 0) +
                (GerberBlockShapes.#turnsOver(outer) ? -rotation : rotation),
            scale: Number(inner?.scale || 1) * Number(outer?.scale || 1)
        }
    }

    /**
     * Tells whether a transform shows a shape from its other side. Mirroring
     * along both axes only turns it.
     * @param {object} transform Transform.
     * @returns {boolean}
     */
    static #turnsOver(transform) {
        return transform?.mirror === 'x' || transform?.mirror === 'y'
    }
}
