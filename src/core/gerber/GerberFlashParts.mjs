// Nobody can tell a polygon with more corners from a circle, and no target mark
// has more rings. The numbers come from files.
const MOST_PIECES = 360

/**
 * One area of a flash, relative to the origin of its aperture: a circle, a
 * polygon, or several shapes that only cut each other.
 * @typedef {{ isClear: boolean, x?: number, y?: number, radius?: number, points?: { x: number, y: number }[], shapes?: FlashShape[] }} FlashShape
 */

/** Tells which parts a flash has, and which shapes these parts are. */
export class GerberFlashParts {
    /**
     * Returns the parts of a flash in the order of their exposure.
     * @param {object} flash Flash of a macro or of a standard aperture.
     * @returns {object[]} Parts as an aperture macro states them.
     */
    static of(flash) {
        const { shape, width, height, diameter, vertices, rotation } = flash
        const { hole, primitives } = flash
        if (shape === 'macro') return primitives || []

        const type = shape || 'circle'
        const origin = { x: 0, y: 0 }
        const parts = [
            { type, width, height, diameter, vertices, rotation, ...origin }
        ]
        if (shape === 'obround') {
            const round = Math.min(width, height)
            const x = (width - round) / 2
            const y = (height - round) / 2
            parts[0] = {
                type: 'line',
                width: round,
                x1: -x,
                y1: -y,
                x2: x,
                y2: y
            }
            parts.push(
                { type: 'circle', diameter: round, x: -x, y: -y },
                { type: 'circle', diameter: round, x, y }
            )
        }
        if (hole) parts.push({ ...hole, type: hole.shape, exposure: 'clear' })
        return parts
    }

    /**
     * Returns what a flash does with its parts before it moves them to its
     * place. The parser has scaled the sizes of standard apertures already.
     * @param {object} flash Flash.
     * @returns {{ mirror?: string, rotation?: number, scale?: number }}
     */
    static transform({ shape, transform }) {
        return shape === 'macro' || shape === 'block'
            ? { ...transform }
            : { ...transform, scale: 1 }
    }

    /**
     * Returns the shapes of parts.
     * @param {object[]} parts Parts as an aperture macro states them.
     * @returns {FlashShape[]} Shapes in the same order.
     */
    static shapes(parts) {
        return parts.map((part) => {
            const isClear = part.exposure === 'clear'
            const inner = GerberFlashParts.#innerParts(part)
            if (inner)
                return { isClear, shapes: GerberFlashParts.shapes(inner) }

            // Every part turns around the origin of its macro, not around its
            // own center.
            const radians = (Number(part.rotation || 0) * Math.PI) / 180
            const cosine = Math.cos(radians)
            const sine = Math.sin(radians)
            const turn = ([x, y]) => ({
                x: x * cosine - y * sine,
                y: x * sine + y * cosine
            })
            const { type, x = 0, y = 0, diameter } = part
            return type === 'circle'
                ? {
                      isClear,
                      ...turn([x, y]),
                      radius: GerberFlashParts.#size(diameter) / 2
                  }
                : { isClear, points: GerberFlashParts.#corners(part).map(turn) }
        })
    }

    /**
     * Returns the parts of a ring, a thermal pad, or a target mark.
     * @param {object} part Part.
     * @returns {object[] | null} Parts that only cut each other, or null for a simple part.
     */
    static #innerParts(part) {
        const { type, x, y, rotation, outerDiameter, innerDiameter } = part
        const place = { x, y, rotation }
        const ring = (outer, inner) => ({
            type: 'ring',
            outerDiameter: outer,
            innerDiameter: inner,
            ...place
        })
        const cross = (length, thickness, exposure) =>
            length > 0 && thickness > 0
                ? [
                      [length, thickness],
                      [thickness, length]
                  ].map(([width, height]) => ({
                      type: 'rect',
                      exposure,
                      width,
                      height,
                      ...place
                  }))
                : []

        if (type === 'ring') {
            return [
                { type: 'circle', diameter: outerDiameter, ...place },
                {
                    type: 'circle',
                    exposure: 'clear',
                    diameter: innerDiameter,
                    ...place
                }
            ]
        }
        if (type === 'thermal') {
            return [
                ring(outerDiameter, innerDiameter),
                ...cross(outerDiameter * 2, part.gap, 'clear')
            ]
        }
        if (type !== 'moire') return null

        const thickness = GerberFlashParts.#size(part.ringThickness)
        const gap = GerberFlashParts.#size(part.ringGap)
        const count = thickness ? Math.min(part.ringCount, MOST_PIECES) : 0
        const rings = []
        let diameter = outerDiameter
        for (let index = 0; index < count && diameter > 0; index += 1) {
            rings.push(ring(diameter, diameter - thickness * 2))
            diameter -= (thickness + gap) * 2
        }
        return [
            ...rings,
            ...cross(part.crosshairLength, part.crosshairThickness)
        ]
    }

    /**
     * Returns the corners of a simple part before it is turned.
     * @param {object} part Part that is not round.
     * @returns {number[][]} Corners.
     */
    static #corners(part) {
        const { type, x = 0, y = 0, x1, y1, x2, y2 } = part
        const width = GerberFlashParts.#size(part.width)
        if (type === 'region') {
            return (part.points || []).map((point) => [point.x, point.y])
        }
        if (type === 'line') {
            // It ends straight at its two points.
            const length = Math.hypot(x2 - x1, y2 - y1)
            if (!(length > 0)) return []
            const across = width / 2 / length
            const sideX = (y1 - y2) * across
            const sideY = (x2 - x1) * across
            return [
                [x1 + sideX, y1 + sideY],
                [x1 - sideX, y1 - sideY],
                [x2 - sideX, y2 - sideY],
                [x2 + sideX, y2 + sideY]
            ]
        }
        if (type === 'rect') {
            const height = GerberFlashParts.#size(part.height)
            return [
                [-1, -1],
                [1, -1],
                [1, 1],
                [-1, 1]
            ].map(([right, up]) => [
                x + (right * width) / 2,
                y + (up * height) / 2
            ])
        }
        if (type !== 'polygon') return []

        const count = Math.trunc(Number(part.vertices) || 3)
        const length = Math.min(Math.max(count, 3), MOST_PIECES)
        const radius = GerberFlashParts.#size(part.diameter) / 2
        return Array.from({ length }, (_, index) => {
            const angle = (index / length) * Math.PI * 2
            return [x + Math.cos(angle) * radius, y + Math.sin(angle) * radius]
        })
    }

    /**
     * Returns a size of a part.
     * @param {unknown} value Stated size.
     * @returns {number} Size that is not negative.
     */
    static #size(value) {
        return Math.max(Number(value) || 0, 0)
    }
}

Object.freeze(GerberFlashParts.prototype)
Object.freeze(GerberFlashParts)
