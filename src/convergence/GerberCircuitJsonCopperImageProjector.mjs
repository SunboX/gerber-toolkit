import { GerberAreaCanvas } from '../core/area/GerberAreaCanvas.mjs'
import { GerberAreaCorners } from '../core/area/GerberAreaCorners.mjs'
import { GerberFlashParts } from '../core/gerber/GerberFlashParts.mjs'
import { GerberCircuitJsonMacroImages } from './GerberCircuitJsonMacroImages.mjs'
import { GerberCircuitJsonOutlineShapes } from './GerberCircuitJsonOutlineShapes.mjs'
import { GerberCircuitJsonRoundStroke } from './GerberCircuitJsonRoundStroke.mjs'

/** Composites ordered Gerber copper artwork into canonical BREP geometry. */
export class GerberCircuitJsonCopperImageProjector {
    static #corners = new GerberAreaCorners()

    /**
     * Returns the ordered image geometry of one layer. An exposure that cannot
     * be computed is left out and reported.
     * @param {Record<string, any>[]} primitives Native primitives.
     * @param {import('./GerberCircuitJsonLayerReport.mjs').GerberCircuitJsonLayerReport} report Layer report.
     * @returns {number[][][][]} MultiPolygon image.
     */
    static compose(primitives, report) {
        return GerberCircuitJsonCopperImageProjector.#compose(
            primitives,
            (compute) => report.area(compute)
        )
    }

    /**
     * Returns one primitive's polygon image without unrelated composition.
     * @param {Record<string, any>} primitive Native primitive.
     * @returns {number[][][][]} MultiPolygon geometry.
     */
    static primitiveGeometry(primitive) {
        return GerberCircuitJsonCopperImageProjector.#geometry(primitive)
    }

    /**
     * Returns the image of a macro or of an aperture with a hole before its
     * flash is mirrored, turned, scaled, and moved to its place.
     * @param {Record<string, any>} flash Native flash.
     * @returns {number[][][][]} MultiPolygon geometry. It must not be changed.
     */
    static flashImage(flash) {
        return GerberCircuitJsonMacroImages.get(
            GerberFlashParts.of(flash),
            (parts) =>
                GerberCircuitJsonCopperImageProjector.#shapesImage(
                    GerberFlashParts.shapes(parts)
                )
        )
    }

    /**
     * Emits canonical copper BREP rows from already composed geometry.
     * @param {number[][][][]} image MultiPolygon image.
     * @param {string} layer Canonical copper layer.
     * @param {string} prefix Stable id prefix.
     * @param {boolean | undefined} [coveredWithSolderMask] Mask coverage.
     * @returns {Record<string, any>[]} Canonical rows.
     */
    static rows(image, layer, prefix, coveredWithSolderMask = undefined) {
        return GerberCircuitJsonCopperImageProjector.#rows(
            image,
            layer,
            prefix,
            coveredWithSolderMask
        )
    }

    /**
     * Returns whether a layer needs ordered image composition for fidelity.
     * @param {Record<string, any>[]} primitives Native primitives.
     * @returns {boolean} Whether simple trace/pad projection is insufficient.
     */
    static requiresComposition(primitives) {
        return primitives.some((primitive) => primitive?.polarity === 'clear')
    }

    /**
     * Projects one complex dark flash without composing unrelated primitives.
     * @param {Record<string, any>} primitive Native primitive.
     * @param {string} layer Canonical copper layer.
     * @param {string} id Stable source suffix.
     * @returns {Record<string, any>[]} Canonical BREP rows.
     */
    static projectPrimitive(primitive, layer, id) {
        return GerberCircuitJsonCopperImageProjector.#rows(
            GerberCircuitJsonCopperImageProjector.#geometry(primitive),
            layer,
            `gerber_complex_${id}`
        )
    }

    /**
     * Converts one MultiPolygon image to canonical BREP rows.
     * @param {number[][][][]} image MultiPolygon image.
     * @param {string} layer Canonical copper layer.
     * @param {string} prefix Stable id prefix.
     * @param {boolean | undefined} [coveredWithSolderMask] Mask coverage.
     * @returns {Record<string, any>[]} Canonical rows.
     */
    static #rows(image, layer, prefix, coveredWithSolderMask = undefined) {
        const rows = []
        for (let index = 0; index < image.length; index += 1) {
            const polygon = image[index]
            const rings = polygon
                .map((ring) =>
                    GerberCircuitJsonCopperImageProjector.#circuitRing(ring)
                )
                .filter((ring) => ring.length >= 3)
            if (!rings.length) continue
            rows.push({
                type: 'pcb_copper_pour',
                pcb_copper_pour_id: `${prefix}_${index}`,
                shape: 'brep',
                brep_shape: {
                    outer_ring: { vertices: rings[0] },
                    inner_rings: rings
                        .slice(1)
                        .map((vertices) => ({ vertices }))
                },
                layer,
                ...(coveredWithSolderMask === undefined
                    ? {}
                    : { covered_with_solder_mask: coveredWithSolderMask })
            })
        }
        return rows
    }

    /**
     * Composites one ordered primitive list into an image.
     * @param {Record<string, any>[]} primitives Native primitives.
     * @param {(compute: () => number[][][][]) => number[][][][]} [guard] Runs the computation of one exposure.
     * @returns {number[][][][]} MultiPolygon image.
     */
    static #compose(primitives, guard = (compute) => compute()) {
        const canvas = new GerberAreaCanvas()
        const corners = GerberCircuitJsonCopperImageProjector.#corners
        for (const primitive of primitives) {
            const isClear =
                (primitive?.polarity || primitive?.exposure) === 'clear'
            let isTraced = false
            const image = guard(() => {
                isTraced = GerberCircuitJsonCopperImageProjector.#trace(
                    primitive,
                    corners.clear()
                )
                return isTraced
                    ? []
                    : GerberCircuitJsonCopperImageProjector.#flash(primitive)
            })
            if (isTraced) canvas.exposeOutline(corners, isClear)
            else canvas.expose(image, isClear)
        }
        return canvas.image()
    }

    /**
     * Converts one native primitive into a MultiPolygon operand.
     * @param {Record<string, any>} primitive Native primitive.
     * @returns {number[][][][]} Geometry.
     */
    static #geometry(primitive) {
        const corners = GerberCircuitJsonCopperImageProjector.#corners.clear()
        return GerberCircuitJsonCopperImageProjector.#trace(primitive, corners)
            ? corners.image()
            : GerberCircuitJsonCopperImageProjector.#flash(primitive)
    }

    /**
     * Writes the outline of a primitive that has a single one.
     * @param {Record<string, any>} primitive Native primitive.
     * @param {GerberAreaCorners} corners Receives the outline.
     * @returns {boolean} Whether the outline is complete. A flash with parts or a hole has more than one.
     */
    static #trace(primitive, corners) {
        const positive = GerberCircuitJsonCopperImageProjector.#positive
        if (primitive?.type === 'region') {
            GerberCircuitJsonOutlineShapes.points(corners, primitive.points)
            return true
        }
        if (primitive?.type === 'arc') {
            GerberCircuitJsonRoundStroke.arc(
                corners,
                primitive,
                positive(primitive.width)
            )
            return true
        }
        if (primitive?.type === 'line') {
            GerberCircuitJsonRoundStroke.line(
                corners,
                { x: primitive.x1, y: primitive.y1 },
                { x: primitive.x2, y: primitive.y2 },
                positive(primitive.width)
            )
            return true
        }
        if (primitive?.type !== 'flash') return true
        if (
            primitive.hole ||
            primitive.shape === 'macro' ||
            primitive.shape === 'block'
        ) {
            return false
        }
        GerberCircuitJsonCopperImageProjector.#traceAperture(primitive, corners)
        return true
    }

    /**
     * Writes the outer outline of a flashed standard aperture.
     * @param {Record<string, any>} primitive Native flash.
     * @param {GerberAreaCorners} corners Receives the outline.
     * @returns {void}
     */
    static #traceAperture(primitive, corners) {
        const number = GerberCircuitJsonCopperImageProjector.#number
        const positive = GerberCircuitJsonCopperImageProjector.#positive
        const { shape, transform } = primitive
        const x = number(primitive.x)
        const y = number(primitive.y)
        if (shape === 'circle') {
            GerberCircuitJsonOutlineShapes.circle(
                corners,
                x,
                y,
                positive(primitive.diameter) / 2
            )
        } else if (shape === 'rect' || shape === 'obround') {
            const write =
                shape === 'rect'
                    ? GerberCircuitJsonOutlineShapes.rectangle
                    : GerberCircuitJsonOutlineShapes.capsule
            write(
                corners,
                x,
                y,
                positive(primitive.width),
                positive(primitive.height)
            )
        } else if (shape === 'polygon') {
            const [{ points }] = GerberFlashParts.shapes(
                GerberFlashParts.of(primitive)
            )
            for (const point of points) corners.add(x + point.x, y + point.y)
        }
        // The native parser has scaled the dimensions of a standard aperture.
        const mirror = String(transform?.mirror || 'none')
        corners.transform(
            x,
            y,
            mirror === 'x' || mirror === 'xy' ? -1 : 1,
            mirror === 'y' || mirror === 'xy' ? -1 : 1,
            number(transform?.rotation)
        )
    }

    /**
     * Converts one flash with parts or a hole.
     * @param {Record<string, any>} primitive Native flash.
     * @returns {number[][][][]} Flash geometry.
     */
    static #flash(primitive) {
        const { x, y } = primitive
        if (primitive.shape === 'block') {
            // The shapes of a flashed block have been moved to its place.
            return GerberCircuitJsonCopperImageProjector.#transform(
                GerberCircuitJsonCopperImageProjector.#compose(
                    primitive.primitives || []
                ),
                primitive.transform,
                x,
                y,
                x,
                y
            )
        }
        return GerberCircuitJsonCopperImageProjector.#transform(
            GerberCircuitJsonCopperImageProjector.flashImage(primitive),
            GerberFlashParts.transform(primitive),
            x,
            y
        )
    }

    /**
     * Composites the shapes of a flash around its origin.
     * @param {import('../core/gerber/GerberFlashParts.mjs').FlashShape[]} shapes Shapes in the order of their exposure.
     * @returns {number[][][][]} Local geometry.
     */
    static #shapesImage(shapes) {
        const canvas = new GerberAreaCanvas()
        for (const { isClear, x, y, radius, points, shapes: inner } of shapes) {
            if (inner) {
                canvas.expose(
                    GerberCircuitJsonCopperImageProjector.#shapesImage(inner),
                    isClear
                )
                continue
            }
            const corners =
                GerberCircuitJsonCopperImageProjector.#corners.clear()
            if (points) GerberCircuitJsonOutlineShapes.points(corners, points)
            else GerberCircuitJsonOutlineShapes.circle(corners, x, y, radius)
            canvas.exposeOutline(corners, isClear)
        }
        return canvas.image()
    }

    /**
     * Mirrors, scales, and turns an image around its origin, and moves the
     * origin to a point.
     * @param {number[][][][]} geometry Geometry.
     * @param {Record<string, any>} transform Aperture transform.
     * @param {unknown} targetX Point X.
     * @param {unknown} targetY Point Y.
     * @param {unknown} [originX] Origin X.
     * @param {unknown} [originY] Origin Y.
     * @returns {number[][][][]} Transformed geometry.
     */
    static #transform(
        geometry,
        transform,
        targetX,
        targetY,
        originX = 0,
        originY = 0
    ) {
        const number = GerberCircuitJsonCopperImageProjector.#number
        const mirror = String(transform?.mirror || 'none')
        const scale = number(transform?.scale, 1)
        const scaleX = (mirror === 'x' || mirror === 'xy' ? -1 : 1) * scale
        const scaleY = (mirror === 'y' || mirror === 'xy' ? -1 : 1) * scale
        const radians = (number(transform?.rotation) * Math.PI) / 180
        const cosine = Math.cos(radians)
        const sine = Math.sin(radians)
        const [toX, toY] = [number(targetX), number(targetY)]
        const [fromX, fromY] = [number(originX), number(originY)]
        return geometry.map((polygon) =>
            polygon.map((ring) =>
                ring.map(([x, y]) => {
                    const localX = (x - fromX) * scaleX
                    const localY = (y - fromY) * scaleY
                    return [
                        toX + localX * cosine - localY * sine,
                        toY + localX * sine + localY * cosine
                    ]
                })
            )
        )
    }

    /**
     * Converts a clipping ring to CircuitJSON vertices without closure repeat.
     * @param {number[][]} ring Clipping ring.
     * @returns {{ x: number, y: number }[]} CircuitJSON ring.
     */
    static #circuitRing(ring) {
        const points = ring.map(([x, y]) => ({ x, y }))
        if (
            points.length > 1 &&
            points[0].x === points.at(-1).x &&
            points[0].y === points.at(-1).y
        ) {
            points.pop()
        }
        return points
    }

    /** @param {unknown} value Candidate. @param {number} [fallback] Fallback. @returns {number} Finite number. */
    static #number(value, fallback = 0) {
        const number = Number(value)
        return Number.isFinite(number) ? number : fallback
    }

    /** @param {unknown} value Candidate. @returns {number} Positive number. */
    static #positive(value) {
        return Math.max(
            GerberCircuitJsonCopperImageProjector.#number(value),
            0.000001
        )
    }
}

Object.freeze(GerberCircuitJsonCopperImageProjector.prototype)
Object.freeze(GerberCircuitJsonCopperImageProjector)
