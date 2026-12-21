import { GerberAreaCanvas } from '../core/area/GerberAreaCanvas.mjs'
import { GerberAreaCorners } from '../core/area/GerberAreaCorners.mjs'
import { GerberAreaOperation } from '../core/area/GerberAreaOperation.mjs'
import { GerberCircuitJsonApertureHoleProjector } from './GerberCircuitJsonApertureHoleProjector.mjs'
import { GerberCircuitJsonMacroImages } from './GerberCircuitJsonMacroImages.mjs'
import { GerberCircuitJsonOutlineShapes } from './GerberCircuitJsonOutlineShapes.mjs'
import { GerberCircuitJsonRoundStroke } from './GerberCircuitJsonRoundStroke.mjs'
import { GerberCircuitJsonSquareStroke } from './GerberCircuitJsonSquareStroke.mjs'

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
            GerberCircuitJsonOutlineShapes.regularPolygon(
                corners,
                x,
                y,
                positive(primitive.diameter) / 2,
                primitive.vertices,
                number(primitive.rotation ?? transform?.rotation)
            )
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
        if (primitive.shape === 'macro') {
            return GerberCircuitJsonCopperImageProjector.#transform(
                GerberCircuitJsonMacroImages.get(
                    primitive.primitives || [],
                    GerberCircuitJsonCopperImageProjector.#macro
                ),
                primitive.transform,
                primitive.x,
                primitive.y
            )
        }
        if (primitive.shape === 'block') {
            return GerberCircuitJsonCopperImageProjector.#transformAround(
                GerberCircuitJsonCopperImageProjector.#compose(
                    primitive.primitives || []
                ),
                primitive.transform,
                primitive.x,
                primitive.y
            )
        }
        return GerberCircuitJsonApertureHoleProjector.subtract(
            GerberCircuitJsonCopperImageProjector.#outline((corners) =>
                GerberCircuitJsonCopperImageProjector.#traceAperture(
                    primitive,
                    corners
                )
            ),
            primitive
        )
    }

    /**
     * Returns the image of one outline.
     * @param {(corners: GerberAreaCorners) => void} write Writes the outline.
     * @returns {number[][][][]} MultiPolygon.
     */
    static #outline(write) {
        const corners = GerberCircuitJsonCopperImageProjector.#corners.clear()
        write(corners)
        return corners.image()
    }

    /**
     * Composites aperture-macro child exposures in local coordinates.
     * @param {Record<string, any>[]} primitives Macro children.
     * @returns {number[][][][]} Local macro geometry.
     */
    static #macro(primitives) {
        const canvas = new GerberAreaCanvas()
        for (const primitive of primitives) {
            canvas.expose(
                GerberCircuitJsonCopperImageProjector.#macroGeometry(primitive),
                primitive.exposure === 'clear'
            )
        }
        return canvas.image()
    }

    /**
     * Converts one macro child primitive.
     * @param {Record<string, any>} primitive Macro child.
     * @returns {number[][][][]} Local geometry.
     */
    static #macroGeometry(primitive) {
        const outline = GerberCircuitJsonCopperImageProjector.#outline
        const number = GerberCircuitJsonCopperImageProjector.#number
        const positive = GerberCircuitJsonCopperImageProjector.#positive
        const x = number(primitive.x)
        const y = number(primitive.y)
        const rotation = number(primitive.rotation)
        if (primitive.type === 'circle') {
            return outline((corners) =>
                GerberCircuitJsonOutlineShapes.circle(
                    corners,
                    x,
                    y,
                    positive(primitive.diameter) / 2
                )
            )
        }
        if (primitive.type === 'line') {
            return outline((corners) => {
                GerberCircuitJsonOutlineShapes.points(
                    corners,
                    GerberCircuitJsonSquareStroke.points(
                        [
                            { x: primitive.x1, y: primitive.y1 },
                            { x: primitive.x2, y: primitive.y2 }
                        ],
                        positive(primitive.width)
                    )
                )
                if (rotation) corners.transform(0, 0, 1, 1, rotation)
            })
        }
        if (primitive.type === 'rect') {
            return outline((corners) => {
                GerberCircuitJsonOutlineShapes.rectangle(
                    corners,
                    x,
                    y,
                    positive(primitive.width),
                    positive(primitive.height)
                )
                if (rotation) corners.transform(x, y, 1, 1, rotation)
            })
        }
        if (primitive.type === 'region') {
            return outline((corners) => {
                GerberCircuitJsonOutlineShapes.points(corners, primitive.points)
                if (rotation) corners.transform(0, 0, 1, 1, rotation)
            })
        }
        if (primitive.type === 'polygon') {
            return outline((corners) =>
                GerberCircuitJsonOutlineShapes.regularPolygon(
                    corners,
                    x,
                    y,
                    positive(primitive.diameter) / 2,
                    primitive.vertices,
                    rotation
                )
            )
        }
        if (primitive.type === 'moire') {
            return GerberCircuitJsonCopperImageProjector.#moire(primitive)
        }
        if (primitive.type === 'thermal') {
            return GerberCircuitJsonCopperImageProjector.#thermal(primitive)
        }
        return []
    }

    /**
     * Builds approximate standard moire rings plus crosshairs.
     * @param {Record<string, any>} primitive Macro moire.
     * @returns {number[][][][]} Moire geometry.
     */
    static #moire(primitive) {
        const x = GerberCircuitJsonCopperImageProjector.#number(primitive.x)
        const y = GerberCircuitJsonCopperImageProjector.#number(primitive.y)
        const thickness = GerberCircuitJsonCopperImageProjector.#positive(
            primitive.ringThickness
        )
        const gap = Math.max(
            0,
            GerberCircuitJsonCopperImageProjector.#number(primitive.ringGap)
        )
        const count = Math.max(0, Math.trunc(Number(primitive.ringCount) || 0))
        const parts = []
        let diameter = GerberCircuitJsonCopperImageProjector.#positive(
            primitive.outerDiameter
        )
        for (let index = 0; index < count && diameter > 0; index += 1) {
            const outer = GerberCircuitJsonCopperImageProjector.#outline(
                (corners) =>
                    GerberCircuitJsonOutlineShapes.circle(
                        corners,
                        x,
                        y,
                        diameter / 2
                    )
            )
            const innerDiameter = Math.max(0, diameter - thickness * 2)
            const ring = innerDiameter
                ? GerberAreaOperation.difference(
                      outer,
                      GerberCircuitJsonCopperImageProjector.#outline(
                          (corners) =>
                              GerberCircuitJsonOutlineShapes.circle(
                                  corners,
                                  x,
                                  y,
                                  innerDiameter / 2
                              )
                      )
                  )
                : outer
            parts.push(ring)
            diameter -= (thickness + gap) * 2
        }
        const crossLength = GerberCircuitJsonCopperImageProjector.#positive(
            primitive.crosshairLength
        )
        const crossWidth = GerberCircuitJsonCopperImageProjector.#positive(
            primitive.crosshairThickness
        )
        parts.push(
            GerberCircuitJsonCopperImageProjector.#outline((corners) =>
                GerberCircuitJsonOutlineShapes.rectangle(
                    corners,
                    x,
                    y,
                    crossLength,
                    crossWidth
                )
            ),
            GerberCircuitJsonCopperImageProjector.#outline((corners) =>
                GerberCircuitJsonOutlineShapes.rectangle(
                    corners,
                    x,
                    y,
                    crossWidth,
                    crossLength
                )
            )
        )
        return GerberCircuitJsonCopperImageProjector.#rotate(
            GerberAreaOperation.union(parts),
            primitive.rotation,
            0,
            0
        )
    }

    /**
     * Builds a thermal annulus with two orthogonal clearance bars.
     * @param {Record<string, any>} primitive Macro thermal.
     * @returns {number[][][][]} Thermal geometry.
     */
    static #thermal(primitive) {
        const x = GerberCircuitJsonCopperImageProjector.#number(primitive.x)
        const y = GerberCircuitJsonCopperImageProjector.#number(primitive.y)
        const outerDiameter = GerberCircuitJsonCopperImageProjector.#positive(
            primitive.outerDiameter
        )
        const innerDiameter = Math.max(
            0,
            GerberCircuitJsonCopperImageProjector.#number(
                primitive.innerDiameter
            )
        )
        const outer = GerberCircuitJsonCopperImageProjector.#outline(
            (corners) =>
                GerberCircuitJsonOutlineShapes.circle(
                    corners,
                    x,
                    y,
                    outerDiameter / 2
                )
        )
        const ring = innerDiameter
            ? GerberAreaOperation.difference(
                  outer,
                  GerberCircuitJsonCopperImageProjector.#outline((corners) =>
                      GerberCircuitJsonOutlineShapes.circle(
                          corners,
                          x,
                          y,
                          innerDiameter / 2
                      )
                  )
              )
            : outer
        const gap = GerberCircuitJsonCopperImageProjector.#positive(
            primitive.gap
        )
        const gaps = [
            ...GerberCircuitJsonCopperImageProjector.#outline((corners) =>
                GerberCircuitJsonOutlineShapes.rectangle(
                    corners,
                    x,
                    y,
                    outerDiameter * 2,
                    gap
                )
            ),
            ...GerberCircuitJsonCopperImageProjector.#outline((corners) =>
                GerberCircuitJsonOutlineShapes.rectangle(
                    corners,
                    x,
                    y,
                    gap,
                    outerDiameter * 2
                )
            )
        ]
        return GerberCircuitJsonCopperImageProjector.#rotate(
            GerberAreaOperation.difference(ring, gaps),
            primitive.rotation,
            0,
            0
        )
    }

    /**
     * Applies aperture mirror/scale/rotation and flash translation.
     * @param {number[][][][]} geometry Local geometry.
     * @param {Record<string, any>} transform Aperture transform.
     * @param {unknown} translateX Flash X.
     * @param {unknown} translateY Flash Y.
     * @returns {number[][][][]} Transformed geometry.
     */
    static #transform(
        geometry,
        transform = {},
        translateX = 0,
        translateY = 0
    ) {
        const mirror = String(transform?.mirror || 'none')
        const scale = GerberCircuitJsonCopperImageProjector.#number(
            transform?.scale,
            1
        )
        const scaleX = (mirror === 'x' || mirror === 'xy' ? -1 : 1) * scale
        const scaleY = (mirror === 'y' || mirror === 'xy' ? -1 : 1) * scale
        const radians =
            (GerberCircuitJsonCopperImageProjector.#number(
                transform?.rotation
            ) *
                Math.PI) /
            180
        const cosine = Math.cos(radians)
        const sine = Math.sin(radians)
        const dx = GerberCircuitJsonCopperImageProjector.#number(translateX)
        const dy = GerberCircuitJsonCopperImageProjector.#number(translateY)
        return geometry.map((polygon) =>
            polygon.map((ring) =>
                ring.map(([x, y]) => {
                    const scaledX = x * scaleX
                    const scaledY = y * scaleY
                    return [
                        dx + scaledX * cosine - scaledY * sine,
                        dy + scaledX * sine + scaledY * cosine
                    ]
                })
            )
        )
    }

    /**
     * Applies an aperture transform around an already positioned flash center.
     * The coordinates of the parts still require the explicit scale.
     * @param {number[][][][]} geometry Positioned geometry.
     * @param {Record<string, any>} transform Aperture transform.
     * @param {unknown} pivotX Flash center X.
     * @param {unknown} pivotY Flash center Y.
     * @returns {number[][][][]} Transformed geometry.
     */
    static #transformAround(geometry, transform = {}, pivotX = 0, pivotY = 0) {
        const mirror = String(transform?.mirror || 'none')
        const scale = GerberCircuitJsonCopperImageProjector.#number(
            transform?.scale,
            1
        )
        const scaleX = (mirror === 'x' || mirror === 'xy' ? -1 : 1) * scale
        const scaleY = (mirror === 'y' || mirror === 'xy' ? -1 : 1) * scale
        const radians =
            (GerberCircuitJsonCopperImageProjector.#number(
                transform?.rotation
            ) *
                Math.PI) /
            180
        const cosine = Math.cos(radians)
        const sine = Math.sin(radians)
        const x = GerberCircuitJsonCopperImageProjector.#number(pivotX)
        const y = GerberCircuitJsonCopperImageProjector.#number(pivotY)
        return geometry.map((polygon) =>
            polygon.map((ring) =>
                ring.map(([pointX, pointY]) => {
                    const localX = (pointX - x) * scaleX
                    const localY = (pointY - y) * scaleY
                    return [
                        x + localX * cosine - localY * sine,
                        y + localX * sine + localY * cosine
                    ]
                })
            )
        )
    }

    /**
     * Rotates a MultiPolygon around one point.
     * @param {number[][][][]} geometry Geometry.
     * @param {unknown} rotation Rotation degrees.
     * @param {number} x Pivot X.
     * @param {number} y Pivot Y.
     * @returns {number[][][][]} Rotated geometry.
     */
    static #rotate(geometry, rotation, x, y) {
        const degrees = GerberCircuitJsonCopperImageProjector.#number(rotation)
        if (!degrees) return geometry
        return GerberCircuitJsonCopperImageProjector.#transformAround(
            geometry,
            { rotation: degrees },
            x,
            y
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
