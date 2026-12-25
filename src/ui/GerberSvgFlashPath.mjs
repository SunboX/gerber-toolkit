import { GerberCircuitJsonCopperImageProjector } from '../convergence/GerberCircuitJsonCopperImageProjector.mjs'
import { GerberFlashParts } from '../core/gerber/GerberFlashParts.mjs'

// Exact images have circles with 32 sides. The corners lie on the circle, and
// the middle of a side is this share of the radius away from the center.
const NEAREST = Math.cos(Math.PI / 32)
// Corners lie on a grid, and files round their numbers, too.
const TOLERANCE = 0.000005
// Browsers find the center of arcs of about a half turn only roughly.
const LARGEST_TURN = 2.5

/** Writes the exact image of a flash as one SVG path with real arcs. */
export class GerberSvgFlashPath {
    static #known = new WeakMap()

    /**
     * Returns the path of a macro or of an aperture with a hole before its
     * flash is mirrored, turned, scaled, and moved to its place.
     * @param {object} flash Flash.
     * @returns {string} Path data, empty when nothing is left of the flash or its image cannot be computed.
     */
    static data(flash) {
        const image = GerberSvgFlashPath.#image(flash)
        let data = GerberSvgFlashPath.#known.get(image)
        if (data === undefined) {
            const parts = GerberFlashParts.of(flash)
            const circles = GerberSvgFlashPath.#circles(
                GerberFlashParts.shapes(parts)
            )
            data = image
                .flat()
                .map((ring) => GerberSvgFlashPath.#ring(ring, circles))
                .join('')
            GerberSvgFlashPath.#known.set(image, data)
        }
        return data
    }

    /**
     * Returns the image of a flash.
     * @param {object} flash Flash.
     * @returns {number[][][][]} Polygons with closed rings.
     */
    static #image(flash) {
        try {
            return GerberCircuitJsonCopperImageProjector.flashImage(flash)
        } catch {
            // One pad that cannot be computed must not take the drawing away.
            return []
        }
    }

    /**
     * Collects the circles among shapes.
     * @param {import('../core/gerber/GerberFlashParts.mjs').FlashShape[]} shapes Shapes.
     * @returns {{ x: number, y: number, radius: number }[]}
     */
    static #circles(shapes) {
        return shapes.flatMap((shape) =>
            shape.shapes
                ? GerberSvgFlashPath.#circles(shape.shapes)
                : shape.radius
                  ? shape
                  : []
        )
    }

    /**
     * Writes a closed ring. Sides along the same circle become arcs.
     * @param {number[][]} ring Corners, the first one again at the end.
     * @param {{ x: number, y: number, radius: number }[]} circles Circles of the flash.
     * @returns {string}
     */
    static #ring(ring, circles) {
        const found = ring
            .slice(1)
            .map((end, index) =>
                circles.find((circle) =>
                    GerberSvgFlashPath.#isAlong(circle, ring[index], end)
                )
            )
        // An arc must not be cut where the ring happens to start.
        const begin = Math.max(
            found.findIndex((circle, index) => circle !== found.at(index - 1)),
            0
        )
        const sides = [...found.slice(begin), ...found.slice(0, begin)]
        const corners = [...ring.slice(begin, -1), ...ring.slice(0, begin + 1)]
        let path = `M${GerberSvgFlashPath.#point(corners[0])}`
        let first = 0
        for (let last = 1; last <= sides.length; last += 1) {
            if (last < sides.length && sides[last] === sides[first]) continue
            const way = corners.slice(first, last + 1)
            path += sides[first]
                ? GerberSvgFlashPath.#arcs(way, sides[first])
                : GerberSvgFlashPath.#lines(way.slice(1))
            first = last
        }
        return `${path}Z`
    }

    /**
     * Tells whether a side belongs to a circle of an exact image.
     * @param {{ x: number, y: number, radius: number }} circle Circle.
     * @param {number[]} start Start of the side.
     * @param {number[]} end End of the side.
     * @returns {boolean}
     */
    static #isAlong({ x, y, radius }, start, end) {
        const middle = [(start[0] + end[0]) / 2, (start[1] + end[1]) / 2]
        return [start, end, middle].every((point) => {
            const distance = Math.hypot(point[0] - x, point[1] - y)
            return (
                distance < radius + TOLERANCE &&
                distance > radius * NEAREST - TOLERANCE
            )
        })
    }

    /**
     * Writes the way along a circle. Corners where it meets other shapes can
     * lie inside of the circle. An arc passes over them, but none starts or
     * ends there.
     * @param {number[][]} corners Corners. The path has reached the first one.
     * @param {{ x: number, y: number, radius: number }} circle Circle.
     * @returns {string}
     */
    static #arcs(corners, { x, y, radius }) {
        const isOn = (corner) =>
            Math.hypot(corner[0] - x, corner[1] - y) > radius - TOLERANCE
        const stops = corners.filter(isOn)
        if (stops.length < 2) return GerberSvgFlashPath.#lines(corners.slice(1))

        const size = GerberSvgFlashPath.#round(radius)
        const arc = (end, turn) =>
            `A${size} ${size} 0 0 ${turn > 0 ? 1 : 0} ` +
            GerberSvgFlashPath.#point(end)
        let path = GerberSvgFlashPath.#lines(
            corners.slice(1, corners.findIndex(isOn) + 1)
        )
        let [reached] = stops
        let turn = 0
        for (const stop of stops.slice(1)) {
            const [fromX, fromY] = [reached[0] - x, reached[1] - y]
            const [toX, toY] = [stop[0] - x, stop[1] - y]
            const step = Math.atan2(
                fromX * toY - fromY * toX,
                fromX * toX + fromY * toY
            )
            if (Math.abs(turn + step) > LARGEST_TURN) {
                path += arc(reached, turn)
                turn = 0
            }
            turn += step
            reached = stop
        }
        return (
            path +
            arc(reached, turn) +
            GerberSvgFlashPath.#lines(
                corners.slice(corners.findLastIndex(isOn) + 1)
            )
        )
    }

    /**
     * Writes straight lines.
     * @param {number[][]} corners Ends of the lines.
     * @returns {string}
     */
    static #lines(corners) {
        return corners
            .map((corner) => `L${GerberSvgFlashPath.#point(corner)}`)
            .join('')
    }

    /**
     * Writes a point.
     * @param {number[]} point Point.
     * @returns {string}
     */
    static #point([x, y]) {
        return `${GerberSvgFlashPath.#round(x)} ${GerberSvgFlashPath.#round(y)}`
    }

    /**
     * Rounds a number of a path.
     * @param {number} value Number.
     * @returns {number}
     */
    static #round(value) {
        return Number(value.toFixed(6))
    }
}
