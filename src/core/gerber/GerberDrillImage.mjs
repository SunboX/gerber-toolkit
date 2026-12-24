import { GerberArcSampler } from './GerberArcSampler.mjs'
import { GerberPrimitiveBuilder } from './GerberPrimitiveBuilder.mjs'

/** @typedef {{ x: number, y: number }} Point */
/** @typedef {{ points: Point[], diameter: number }} Stroke Way of a round tool. */
/** @typedef {{ toFile: (point: Point) => Point, scale: number }} Place Place and scale of the shapes of a block. */

/**
 * Finds the holes in the image of a drill file that is written in Gerber
 * commands. Such a file flashes a circle for a hole and draws along a slot.
 */
export class GerberDrillImage {
    /**
     * Separates the holes of a drill file from its other shapes.
     * @param {object[]} primitives Shapes of the file.
     * @param {boolean} plated Whether the holes of the file are plated.
     * @returns {{ drills: object[], primitives: object[] }} Holes like those of an Excellon file, and shapes that no round tool leaves in one go.
     */
    static separate(primitives, plated) {
        const drills = []
        const place = { toFile: (point) => point, scale: 1 }
        const rest = GerberDrillImage.#takeHoles(primitives, place, (hole) =>
            drills.push({ ...hole, plated })
        )
        return { drills, primitives: rest }
    }

    /**
     * Hands over the holes among some shapes and returns the other shapes.
     * @param {object[]} primitives Shapes of the file or of a block.
     * @param {Place} place Place of the shapes.
     * @param {(hole: object) => void} onHole Receives every hole.
     * @returns {object[]} Shapes that are no holes.
     */
    static #takeHoles(primitives, place, onHole) {
        return primitives.flatMap((primitive) => {
            // A clear shape removes something instead of drilling it.
            if (primitive.polarity === 'clear') return [primitive]
            if (primitive.shape === 'block') {
                const rest = GerberDrillImage.#takeHoles(
                    primitive.primitives,
                    GerberDrillImage.#placeInBlock(primitive, place),
                    onHole
                )
                return rest.length ? [{ ...primitive, primitives: rest }] : []
            }

            const stroke = GerberDrillImage.#stroke(primitive)
            if (!stroke) return [primitive]
            GerberDrillImage.#holes(stroke, place).forEach(onHole)
            return []
        })
    }

    /**
     * Returns the way of a round tool that leaves the same area as a shape.
     * @param {object} primitive Dark shape.
     * @returns {Stroke | null} Way, or null for other areas.
     */
    static #stroke(primitive) {
        const { type, shape, x, y, width, height } = primitive
        if (type === 'line' || type === 'arc') {
            return {
                points: GerberArcSampler.points(primitive),
                diameter: width
            }
        }
        // An aperture with a hole of its own flashes a ring.
        if (type !== 'flash' || primitive.hole) return null
        if (shape === 'circle') {
            return { points: [{ x, y }], diameter: primitive.diameter }
        }
        if (shape !== 'obround') return null

        const reach = (width - height) / 2
        const end = { x: Math.max(reach, 0), y: Math.max(-reach, 0) }
        return {
            points: [-1, 1].map((sign) =>
                GerberPrimitiveBuilder.transformPoint(
                    { x: sign * end.x, y: sign * end.y },
                    // The size of a flash is scaled already.
                    { ...primitive.transform, scale: 1 },
                    x,
                    y
                )
            ),
            diameter: Math.min(width, height)
        }
    }

    /**
     * Turns the way of a tool into holes: a slot for every straight part, or a
     * round hole when the tool stays at one point.
     * @param {Stroke} stroke Way of the tool.
     * @param {Place} place Place of the shape.
     * @returns {object[]} Holes.
     */
    static #holes(stroke, place) {
        const diameter = GerberDrillImage.#round(stroke.diameter * place.scale)
        const points = stroke.points.map(place.toFile).map(({ x, y }) => ({
            x: GerberDrillImage.#round(x),
            y: GerberDrillImage.#round(y)
        }))
        const slots = points
            .slice(1)
            .map(({ x: x2, y: y2 }, index) => {
                const { x: x1, y: y1 } = points[index]
                return { type: 'slot', x1, y1, x2, y2, diameter }
            })
            .filter(({ x1, y1, x2, y2 }) => x1 !== x2 || y1 !== y2)
        return slots.length ? slots : [{ ...points[0], diameter }]
    }

    /**
     * Returns the place of the shapes of a flashed block.
     * @param {object} block Flash of a block, whose shapes lie at its point.
     * @param {Place} place Place of the block.
     * @returns {Place}
     */
    static #placeInBlock(block, place) {
        const { transform, x, y } = block
        return {
            toFile: (point) =>
                place.toFile(
                    GerberPrimitiveBuilder.transformPoint(
                        { x: point.x - x, y: point.y - y },
                        transform,
                        x,
                        y
                    )
                ),
            scale: place.scale * Math.abs(Number(transform?.scale || 1))
        }
    }

    /**
     * Rounds one numeric value.
     * @param {number} value Numeric value.
     * @returns {number}
     */
    static #round(value) {
        return Number(Number(value || 0).toFixed(6))
    }
}
