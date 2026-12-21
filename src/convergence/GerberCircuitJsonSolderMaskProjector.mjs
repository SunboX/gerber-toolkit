import { GerberAreaStencil } from '../core/area/GerberAreaStencil.mjs'
import { GerberCircuitJsonCopperImageProjector } from './GerberCircuitJsonCopperImageProjector.mjs'

/** Splits canonical copper into mask-covered and exposed BREP geometry. */
export class GerberCircuitJsonSolderMaskProjector {
    /**
     * Projects separate copper primitives against the mask openings of the same
     * side. A primitive that lies completely on one side of the mask keeps its
     * canonical row.
     * @param {Record<string, any>[]} copper Native copper primitives.
     * @param {number[][][][]} openings Composed solder-mask openings.
     * @param {string} layer Canonical copper layer.
     * @param {number} layerIndex Stable layer index.
     * @param {(primitive: Record<string, any>, id: string) => Record<string, any>[]} projectPrimitive Canonical primitive projector.
     * @param {import('./GerberCircuitJsonLayerReport.mjs').GerberCircuitJsonLayerReport} report Layer report.
     * @returns {Record<string, any>[]} Covered/exposed copper rows.
     */
    static project(
        copper,
        openings,
        layer,
        layerIndex,
        projectPrimitive,
        report
    ) {
        const stencil = new GerberAreaStencil(openings)
        return copper.flatMap((primitive, index) =>
            report.area(() =>
                GerberCircuitJsonSolderMaskProjector.#primitive(
                    primitive,
                    stencil,
                    layer,
                    `${layerIndex}_${index}`,
                    projectPrimitive
                )
            )
        )
    }

    /**
     * Projects one copper primitive against the mask openings.
     * @param {Record<string, any>} primitive Native copper primitive.
     * @param {GerberAreaStencil} stencil Mask openings.
     * @param {string} layer Canonical copper layer.
     * @param {string} id Stable source suffix.
     * @param {(primitive: Record<string, any>, id: string) => Record<string, any>[]} projectPrimitive Canonical primitive projector.
     * @returns {Record<string, any>[]} Covered/exposed copper rows.
     */
    static #primitive(primitive, stencil, layer, id, projectPrimitive) {
        const image =
            GerberCircuitJsonCopperImageProjector.primitiveGeometry(primitive)
        if (!image.length) return []
        const { inside: exposed, outside: covered } = stencil.split(image)
        if (!exposed.length || !covered.length) {
            const canonical = projectPrimitive(primitive, id)
            if (canonical.length) {
                return canonical.map((row) =>
                    row.type === 'pcb_smtpad'
                        ? {
                              ...row,
                              is_covered_with_solder_mask: !exposed.length
                          }
                        : row
                )
            }
        }
        return GerberCircuitJsonSolderMaskProjector.#rows(
            covered,
            exposed,
            layer,
            id
        )
    }

    /**
     * Splits an already composed physical copper image by mask openings.
     * @param {number[][][][]} image Physical copper image.
     * @param {number[][][][]} openings Physical mask openings.
     * @param {string} layer Canonical copper layer.
     * @param {string} id Stable source suffix.
     * @returns {Record<string, any>[]} Covered/exposed BREP rows.
     */
    static projectImage(image, openings, layer, id) {
        if (!image.length) return []
        const { inside: exposed, outside: covered } = new GerberAreaStencil(
            openings
        ).split(image)
        return GerberCircuitJsonSolderMaskProjector.#rows(
            covered,
            exposed,
            layer,
            id
        )
    }

    /**
     * Emits the covered and the exposed part of copper.
     * @param {number[][][][]} covered Copper below the solder mask.
     * @param {number[][][][]} exposed Copper in mask openings.
     * @param {string} layer Canonical copper layer.
     * @param {string} id Stable source suffix.
     * @returns {Record<string, any>[]} Covered/exposed BREP rows.
     */
    static #rows(covered, exposed, layer, id) {
        return [
            ...GerberCircuitJsonCopperImageProjector.rows(
                covered,
                layer,
                `gerber_masked_${id}`,
                true
            ),
            ...GerberCircuitJsonCopperImageProjector.rows(
                exposed,
                layer,
                `gerber_open_${id}`,
                false
            )
        ]
    }
}

Object.freeze(GerberCircuitJsonSolderMaskProjector.prototype)
Object.freeze(GerberCircuitJsonSolderMaskProjector)
