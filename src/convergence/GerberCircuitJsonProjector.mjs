import { WorkProgress } from 'circuitjson-toolkit/parser'

import { GerberAreaMemory } from '../core/area/GerberAreaMemory.mjs'
import { GerberAreaOperation } from '../core/area/GerberAreaOperation.mjs'
import { GerberCopperObjects } from '../core/gerber/GerberCopperObjects.mjs'
import { GerberCircuitJsonArcSampler } from './GerberCircuitJsonArcSampler.mjs'
import { GerberCircuitJsonArtworkImageProjector } from './GerberCircuitJsonArtworkImageProjector.mjs'
import { GerberCircuitJsonArtworkProjector } from './GerberCircuitJsonArtworkProjector.mjs'
import { GerberCircuitJsonCopperImageProjector } from './GerberCircuitJsonCopperImageProjector.mjs'
import { GerberCircuitJsonLayerImages } from './GerberCircuitJsonLayerImages.mjs'
import { GerberCircuitJsonLayerReport } from './GerberCircuitJsonLayerReport.mjs'
import { GerberCircuitJsonLayerSemantics } from './GerberCircuitJsonLayerSemantics.mjs'
import { GerberCircuitJsonMacroImages } from './GerberCircuitJsonMacroImages.mjs'
import { GerberCircuitJsonOutlineProjector } from './GerberCircuitJsonOutlineProjector.mjs'
import { GerberCircuitJsonOwnershipIndex } from './GerberCircuitJsonOwnershipIndex.mjs'
import { GerberCircuitJsonPhysicalImage } from './GerberCircuitJsonPhysicalImage.mjs'
import { GerberCircuitJsonSolderMaskProjector } from './GerberCircuitJsonSolderMaskProjector.mjs'

/** Shares of the time that is over before the layers are projected. */
const OWNER_SHARE = 0.15
const MASK_SHARE = 0.15

/** Projects standards-representable fabrication geometry into CircuitJSON. */
export class GerberCircuitJsonProjector {
    /**
     * Projects one native composite Gerber document.
     * @param {Record<string, any>} document Native document.
     * @returns {Record<string, any>[]} Canonical CircuitJSON elements.
     */
    static project(document) {
        try {
            return GerberCircuitJsonMacroImages.during(() =>
                GerberCircuitJsonProjector.#project(document)
            )
        } finally {
            GerberAreaMemory.clear()
        }
    }

    /**
     * Projects one native document with all of its layers.
     * @param {Record<string, any>} document Native document.
     * @returns {Record<string, any>[]} Canonical CircuitJSON elements.
     */
    static #project(document) {
        const layers = Array.isArray(document?.pcb?.fabrication?.layers)
            ? document.pcb.fabrication.layers
            : []
        const profile = GerberCircuitJsonOutlineProjector.project(layers)
        const ownership = WorkProgress.part(OWNER_SHARE, () =>
            GerberCircuitJsonOwnershipIndex.build(layers)
        )
        document.diagnostics ||= []
        document.diagnostics.push(...ownership.diagnostics)
        const reports = layers.map(
            (layer) => new GerberCircuitJsonLayerReport(layer)
        )
        const outline = layers.findIndex((layer) =>
            GerberCircuitJsonLayerSemantics.isBoardOutline(layer)
        )
        const domain = GerberCircuitJsonPhysicalImage.domain(
            profile,
            document,
            reports[Math.max(outline, 0)] ?? new GerberCircuitJsonLayerReport()
        )
        const copperLayerCount =
            GerberCircuitJsonLayerSemantics.copperLayerCount(layers)
        const explicitPhysicalPolarity = layers.some(
            (layer) =>
                GerberCircuitJsonPhysicalImage.filePolarity(layer) ||
                layer?.imagePolarity === 'negative'
        )
        if (domain.fallback && explicitPhysicalPolarity) {
            document.diagnostics ||= []
            document.diagnostics.push({
                code: 'GERBER_FILE_POLARITY_DOMAIN_FALLBACK',
                severity: 'warning',
                message:
                    'Negative file or image polarity used aggregate fabrication bounds because no closed board profile was available.'
            })
        }
        const images = new GerberCircuitJsonLayerImages(layers)
        const masks = WorkProgress.part(MASK_SHARE, () =>
            GerberCircuitJsonProjector.#maskImages(
                layers,
                domain,
                reports,
                images
            )
        )
        const viaHoles = GerberCopperObjects.viaHoles(
            layers.flatMap((layer) => layer?.drills || [])
        )
        const model = [
            ...GerberCircuitJsonProjector.#boards(
                document,
                profile,
                copperLayerCount
            ),
            ...profile.cutouts,
            ...ownership.rows
        ]
        WorkProgress.part(1, () =>
            GerberCircuitJsonProjector.#layers(layers, model, reports, {
                domain,
                images,
                masks,
                ownership,
                viaHoles
            })
        )
        for (const report of reports) {
            document.diagnostics.push(...report.diagnostics())
        }
        return model
    }

    /**
     * Projects all layers, one after the other.
     * @param {Record<string, any>[]} layers Native layers.
     * @param {Record<string, any>[]} model List that takes the rows.
     * @param {GerberCircuitJsonLayerReport[]} reports Report of every layer.
     * @param {Record<string, any>} context Board domain, composed images, mask openings, ownership, and holes of vias.
     * @returns {void}
     */
    static #layers(layers, model, reports, context) {
        const sizes = layers.map(
            (layer) =>
                1 +
                GerberCircuitJsonProjector.#primitives(layer).length +
                (layer?.drills?.length || 0)
        )
        const size = sizes.reduce((sum, value) => sum + value, 0)

        for (const [layerIndex, layer] of layers.entries()) {
            const rows = WorkProgress.part(sizes[layerIndex] / size, () =>
                GerberCircuitJsonProjector.#layer(layer, layerIndex, {
                    ...context,
                    report: reports[layerIndex]
                })
            )
            // A layer can have more rows than one call takes arguments.
            for (const row of rows) model.push(row)
        }
    }

    /**
     * Composes the solder-mask openings of every board side. A mask layer that
     * cannot be computed counts as missing.
     * @param {Record<string, any>[]} layers Native layers.
     * @param {ReturnType<typeof GerberCircuitJsonPhysicalImage.domain>} domain Finite board domain.
     * @param {GerberCircuitJsonLayerReport[]} reports Report of every layer.
     * @param {GerberCircuitJsonLayerImages} images Composed file images.
     * @returns {Map<string, number[][][][]>} Openings by side.
     */
    static #maskImages(layers, domain, reports, images) {
        const masks = new Map()
        layers.forEach((layer, index) => {
            const { circuitLayer, kind } =
                GerberCircuitJsonLayerSemantics.resolve(layer)
            if (kind !== 'mask') return
            const report = reports[index]
            const known = masks.get(circuitLayer)
            const openings = report.layer(() => {
                // The layer itself is shown with the same image later on.
                const image = images.get(layer, report, true)
                const own = GerberCircuitJsonPhysicalImage.maskOpenings(
                    GerberCircuitJsonPhysicalImage.generatedImage(
                        image,
                        domain,
                        layer.imagePolarity
                    ),
                    domain,
                    GerberCircuitJsonPhysicalImage.filePolarity(layer)
                )
                return known ? GerberAreaOperation.union([known, own]) : own
            })
            if (openings) masks.set(circuitLayer, openings)
        })
        return masks
    }

    /**
     * Builds one canonical board from the aggregate fabrication bounds.
     * @param {Record<string, any>} document Native document.
     * @param {{ outline: object[] | null, bounds: object | null }} profile Projected profile.
     * @returns {Record<string, any>} Board element.
     */
    static #boards(document, profile, copperLayerCount) {
        if (profile.boards.length) {
            return profile.boards.map((board, index) =>
                GerberCircuitJsonProjector.#boardFromGeometry(
                    board,
                    index,
                    copperLayerCount
                )
            )
        }
        return [
            GerberCircuitJsonProjector.#boardFromGeometry(
                { bounds: document?.pcb?.bounds || {}, outline: null },
                0,
                copperLayerCount
            )
        ]
    }

    /**
     * Builds one canonical board from projected profile geometry.
     * @param {{ outline: object[] | null, bounds: object }} geometry Geometry.
     * @param {number} index Stable board index.
     * @param {number} copperLayerCount Physical copper layer count.
     * @returns {Record<string, any>} Board element.
     */
    static #boardFromGeometry(geometry, index, copperLayerCount) {
        const bounds = geometry.bounds || {}
        const minX = GerberCircuitJsonProjector.#number(bounds.minX)
        const minY = GerberCircuitJsonProjector.#number(bounds.minY)
        const maxX = GerberCircuitJsonProjector.#number(bounds.maxX, minX + 1)
        const maxY = GerberCircuitJsonProjector.#number(bounds.maxY, minY + 1)
        const board = {
            type: 'pcb_board',
            pcb_board_id: `gerber_board_${index}`,
            center: { x: (minX + maxX) / 2, y: (minY + maxY) / 2 },
            width: Math.max(maxX - minX, 0.000001),
            height: Math.max(maxY - minY, 0.000001),
            num_layers: copperLayerCount
        }
        if (geometry.outline) board.outline = geometry.outline
        return board
    }

    /**
     * Projects one fabrication layer without inventing unsupported semantics.
     * @param {Record<string, any>} layer Native layer.
     * @param {number} layerIndex Stable layer index.
     * @param {Record<string, any>} context Board domain, composed images, mask openings, ownership, holes of vias, and layer report.
     * @returns {Record<string, any>[]} Canonical rows.
     */
    static #layer(layer, layerIndex, context) {
        const semantics = GerberCircuitJsonLayerSemantics.resolve(layer)
        const project = {
            copper: GerberCircuitJsonProjector.#copperLayer,
            outline: () => []
        }[semantics.kind]
        const rows = context.report.layer(() =>
            (project || GerberCircuitJsonProjector.#artworkLayer)(
                layer,
                layerIndex,
                semantics,
                context
            )
        )
        const drills = Array.isArray(layer?.drills) ? layer.drills : []
        return [
            ...GerberCircuitJsonLayerSemantics.nameNotes(rows || [], layer),
            ...drills.map((drill, index) =>
                GerberCircuitJsonProjector.#hole(drill, layerIndex, index)
            )
        ]
    }

    /**
     * Projects one copper layer. Separate primitives keep their own rows. A
     * layer with clear exposures, reversed material, or copper beside the
     * board becomes one image.
     * @param {Record<string, any>} layer Native layer.
     * @param {number} layerIndex Stable layer index.
     * @param {Record<string, any>} semantics Layer semantics.
     * @param {Record<string, any>} context Layer context.
     * @returns {Record<string, any>[]} Canonical rows.
     */
    static #copperLayer(layer, layerIndex, semantics, context) {
        const { circuitLayer } = semantics
        const { masks, ownership, report, viaHoles } = context
        const primitives = GerberCircuitJsonProjector.#primitives(layer)
        const openings = masks.get(circuitLayer)
        const image = GerberCircuitJsonProjector.#copperImage(layer, context)
        if (image) {
            return openings
                ? GerberCircuitJsonSolderMaskProjector.projectImage(
                      image.geometry,
                      openings,
                      circuitLayer,
                      `${layerIndex}${image.isPhysical ? '' : '_0'}`
                  )
                : GerberCircuitJsonCopperImageProjector.rows(
                      image.geometry,
                      circuitLayer,
                      `gerber_${image.isPhysical ? 'physical' : 'image'}_${layerIndex}`
                  )
        }
        const project = (primitive, id) =>
            GerberCircuitJsonProjector.#copper(
                primitive,
                circuitLayer,
                id,
                ownership.facts(primitive)
            )
        const projectMasked = openings
            ? GerberCircuitJsonSolderMaskProjector.projector(
                  openings,
                  circuitLayer,
                  project
              )
            : project
        return primitives.flatMap((primitive, index) =>
            report.area(() =>
                GerberCopperObjects.name(
                    projectMasked(primitive, `${layerIndex}_${index}`),
                    GerberCopperObjects.of(primitive, viaHoles)
                )
            )
        )
    }

    /**
     * Composes a copper layer that cannot be shown by separate primitives.
     * @param {Record<string, any>} layer Native layer.
     * @param {Record<string, any>} context Layer context.
     * @returns {{ geometry: number[][][][], isPhysical: boolean } | null} Image, or null when separate primitives are sufficient.
     */
    static #copperImage(layer, { domain, images, report }) {
        const primitives = GerberCircuitJsonProjector.#primitives(layer)
        const filePolarity = GerberCircuitJsonPhysicalImage.filePolarity(layer)
        const isReversed = layer?.imagePolarity === 'negative'
        const isPositive = filePolarity === 'positive' && !isReversed
        const isComposed =
            GerberCircuitJsonCopperImageProjector.requiresComposition(
                primitives
            )
        if (!isComposed) {
            if (!filePolarity && !isReversed) return null
            // Dark copper lies on the board when all of its parts do.
            const isWithin =
                isPositive &&
                primitives.every((primitive) =>
                    GerberCircuitJsonProjector.#isWithin(primitive, domain)
                )
            if (isWithin) return null
        }
        const composed = images.get(layer, report)
        if (!filePolarity && !isReversed) {
            return { geometry: composed, isPhysical: false }
        }
        const { material, isWithin } = GerberCircuitJsonPhysicalImage.material(
            GerberCircuitJsonPhysicalImage.generatedImage(
                composed,
                domain,
                layer.imagePolarity
            ),
            domain,
            filePolarity || 'positive'
        )
        return isPositive && isWithin
            ? { geometry: composed, isPhysical: false }
            : { geometry: material, isPhysical: true }
    }

    /**
     * Tells whether a primitive lies on the board. One that cannot be computed
     * does not decide this, it is reported when it is drawn.
     * @param {Record<string, any>} primitive Native primitive.
     * @param {ReturnType<typeof GerberCircuitJsonPhysicalImage.domain>} domain Finite board domain.
     * @returns {boolean} Whether nothing of it lies beside the board.
     */
    static #isWithin(primitive, domain) {
        try {
            return GerberCircuitJsonPhysicalImage.isWithin(
                GerberCircuitJsonCopperImageProjector.primitiveGeometry(
                    primitive
                ),
                domain
            )
        } catch {
            return true
        }
    }

    /**
     * Projects one layer of legend, paste, or other artwork.
     * @param {Record<string, any>} layer Native layer.
     * @param {number} layerIndex Stable layer index.
     * @param {Record<string, any>} semantics Layer semantics.
     * @param {Record<string, any>} context Layer context.
     * @returns {Record<string, any>[]} Canonical rows.
     */
    static #artworkLayer(layer, layerIndex, semantics, context) {
        const { domain, images, ownership, report } = context
        const { circuitLayer, kind } = semantics
        const primitives = GerberCircuitJsonProjector.#primitives(layer)
        const filePolarity = GerberCircuitJsonPhysicalImage.filePolarity(layer)
        const isPhysical =
            kind !== 'mask' &&
            Boolean(filePolarity || layer?.imagePolarity === 'negative')
        if (
            !isPhysical &&
            !GerberCircuitJsonArtworkImageProjector.requiresComposition(
                primitives
            )
        ) {
            return primitives.flatMap((primitive, index) =>
                report.area(() =>
                    GerberCircuitJsonArtworkProjector.project(
                        primitive,
                        semantics,
                        `${layerIndex}_${index}`,
                        ownership.facts(primitive)
                    )
                )
            )
        }
        const composed = images.get(layer, report)
        const image = isPhysical
            ? GerberCircuitJsonPhysicalImage.material(
                  GerberCircuitJsonPhysicalImage.generatedImage(
                      composed,
                      domain,
                      layer.imagePolarity
                  ),
                  domain,
                  filePolarity || 'positive'
              ).material
            : composed
        return kind === 'silkscreen'
            ? GerberCircuitJsonArtworkImageProjector.silkscreenImage(
                  image,
                  circuitLayer,
                  layerIndex,
                  ownership.commonComponentId(primitives)
              )
            : GerberCircuitJsonArtworkImageProjector.notesImage(
                  image,
                  circuitLayer,
                  layerIndex,
                  kind
              )
    }

    /** @param {Record<string, any>} layer Native layer. @returns {Record<string, any>[]} Its primitives. */
    static #primitives(layer) {
        return Array.isArray(layer?.primitives) ? layer.primitives : []
    }

    /**
     * Projects one copper primitive.
     * @param {Record<string, any>} primitive Native primitive.
     * @param {'top' | 'bottom'} layer Circuit layer.
     * @param {string} id Stable suffix.
     * @returns {Record<string, any>[]} Zero or more rows.
     */
    static #copper(primitive, layer, id, ownership = {}) {
        if (primitive?.type === 'line' || primitive?.type === 'arc') {
            return [
                {
                    type: 'pcb_trace',
                    pcb_trace_id: `gerber_trace_${id}`,
                    route: GerberCircuitJsonProjector.#route(primitive, layer),
                    ...(ownership.pcbComponentId
                        ? { pcb_component_id: ownership.pcbComponentId }
                        : {}),
                    ...(ownership.sourceTraceId
                        ? { source_trace_id: ownership.sourceTraceId }
                        : {})
                }
            ]
        }
        if (primitive?.type === 'region') {
            const points = GerberCircuitJsonProjector.#points(primitive.points)
            return points.length >= 3
                ? [
                      {
                          type: 'pcb_copper_pour',
                          pcb_copper_pour_id: `gerber_pour_${id}`,
                          shape: 'polygon',
                          points,
                          layer,
                          ...(ownership.sourceNetIds?.length === 1
                              ? {
                                    source_net_id: ownership.sourceNetIds[0]
                                }
                              : {})
                      }
                  ]
                : []
        }
        if (primitive?.type !== 'flash') return []
        if (
            primitive.hole ||
            ['block', 'macro', 'polygon'].includes(primitive.shape)
        ) {
            return GerberCircuitJsonCopperImageProjector.projectPrimitive(
                primitive,
                layer,
                id
            ).map((row) => ({
                ...row,
                ...(ownership.sourceNetIds?.length === 1
                    ? { source_net_id: ownership.sourceNetIds[0] }
                    : {})
            }))
        }
        const pad = GerberCircuitJsonProjector.#pad(
            primitive,
            layer,
            id,
            ownership
        )
        return pad ? [pad] : []
    }

    /**
     * Projects one supported aperture flash as non-semantic copper artwork.
     * @param {Record<string, any>} primitive Native flash.
     * @param {'top' | 'bottom'} layer Circuit layer.
     * @param {string} id Stable suffix.
     * @returns {Record<string, any> | null} Pad or null.
     */
    static #pad(primitive, layer, id, ownership = {}) {
        const common = {
            type: 'pcb_smtpad',
            pcb_smtpad_id: `gerber_pad_${id}`,
            x: GerberCircuitJsonProjector.#number(primitive.x),
            y: GerberCircuitJsonProjector.#number(primitive.y),
            layer,
            ...(ownership.pcbComponentId
                ? { pcb_component_id: ownership.pcbComponentId }
                : {}),
            ...(ownership.pcbPortId ? { pcb_port_id: ownership.pcbPortId } : {})
        }
        if (primitive.shape === 'circle') {
            return {
                ...common,
                shape: 'circle',
                radius: Math.max(
                    GerberCircuitJsonProjector.#number(primitive.diameter) / 2,
                    0.000001
                )
            }
        }
        if (primitive.shape === 'rect') {
            const rotation = GerberCircuitJsonProjector.#number(
                primitive.rotation ?? primitive.transform?.rotation
            )
            return {
                ...common,
                shape: rotation === 0 ? 'rect' : 'rotated_rect',
                width: GerberCircuitJsonProjector.#positive(primitive.width),
                height: GerberCircuitJsonProjector.#positive(primitive.height),
                ...(rotation === 0 ? {} : { ccw_rotation: rotation })
            }
        }
        if (primitive.shape === 'obround') {
            const width = GerberCircuitJsonProjector.#positive(primitive.width)
            const height = GerberCircuitJsonProjector.#positive(
                primitive.height
            )
            const rotation = GerberCircuitJsonProjector.#number(
                primitive.rotation ?? primitive.transform?.rotation
            )
            return {
                ...common,
                shape: rotation === 0 ? 'pill' : 'rotated_pill',
                width,
                height,
                radius: Math.min(width, height) / 2,
                ...(rotation === 0 ? {} : { ccw_rotation: rotation })
            }
        }
        return null
    }

    /**
     * Builds a trace route, approximating native arcs at bounded resolution.
     * @param {Record<string, any>} primitive Native stroke.
     * @param {'top' | 'bottom'} layer Circuit layer.
     * @returns {Record<string, any>[]} Route points.
     */
    static #route(primitive, layer) {
        const width = GerberCircuitJsonProjector.#positive(primitive.width)
        const points =
            primitive.type === 'arc'
                ? GerberCircuitJsonArcSampler.points(primitive)
                : [
                      { x: primitive.x1, y: primitive.y1 },
                      { x: primitive.x2, y: primitive.y2 }
                  ]
        return points.map((point) => ({
            route_type: 'wire',
            x: GerberCircuitJsonProjector.#number(point.x),
            y: GerberCircuitJsonProjector.#number(point.y),
            width,
            layer
        }))
    }

    /**
     * Projects one native drill.
     * @param {Record<string, any>} drill Native drill.
     * @param {number} layerIndex Layer index.
     * @param {number} drillIndex Drill index.
     * @returns {Record<string, any>} Canonical hole.
     */
    static #hole(drill, layerIndex, drillIndex) {
        const id = `gerber_hole_${layerIndex}_${drillIndex}`
        if (drill?.type === 'slot') {
            const x1 = GerberCircuitJsonProjector.#number(drill.x1)
            const y1 = GerberCircuitJsonProjector.#number(drill.y1)
            const x2 = GerberCircuitJsonProjector.#number(drill.x2)
            const y2 = GerberCircuitJsonProjector.#number(drill.y2)
            const diameter = GerberCircuitJsonProjector.#positive(
                drill.diameter
            )
            if (drill.plated !== false) {
                const width = Math.hypot(x2 - x1, y2 - y1) + diameter
                const rotation = (Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI
                return {
                    type: 'pcb_plated_hole',
                    pcb_plated_hole_id: id,
                    shape: 'pill',
                    x: (x1 + x2) / 2,
                    y: (y1 + y2) / 2,
                    hole_width: width,
                    hole_height: diameter,
                    outer_width: width,
                    outer_height: diameter,
                    ccw_rotation: rotation,
                    layers: ['top', 'bottom']
                }
            }
            return {
                type: 'pcb_hole',
                pcb_hole_id: id,
                hole_shape: 'pill',
                x: (x1 + x2) / 2,
                y: (y1 + y2) / 2,
                hole_width: Math.hypot(x2 - x1, y2 - y1) + diameter,
                hole_height: diameter,
                ccw_rotation: (Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI,
                layer: 'board'
            }
        }
        const diameter = GerberCircuitJsonProjector.#positive(drill?.diameter)
        if (drill?.plated !== false) {
            return {
                type: 'pcb_plated_hole',
                pcb_plated_hole_id: id,
                shape: 'circle',
                x: GerberCircuitJsonProjector.#number(drill?.x),
                y: GerberCircuitJsonProjector.#number(drill?.y),
                outer_diameter: diameter,
                hole_diameter: diameter,
                layers: ['top', 'bottom']
            }
        }
        return {
            type: 'pcb_hole',
            pcb_hole_id: id,
            hole_shape: 'circle',
            x: GerberCircuitJsonProjector.#number(drill?.x),
            y: GerberCircuitJsonProjector.#number(drill?.y),
            hole_diameter: diameter,
            layer: 'board'
        }
    }

    /** @param {unknown} value Points. @returns {object[]} Finite points. */
    static #points(value) {
        if (!Array.isArray(value)) return []
        return value
            .map((point) => ({ x: Number(point?.x), y: Number(point?.y) }))
            .filter(
                (point) => Number.isFinite(point.x) && Number.isFinite(point.y)
            )
    }

    /** @param {unknown} value Candidate. @param {number} [fallback] Fallback. @returns {number} Finite value. */
    static #number(value, fallback = 0) {
        const number = Number(value)
        return Number.isFinite(number) ? number : fallback
    }

    /** @param {unknown} value Candidate. @returns {number} Positive value. */
    static #positive(value) {
        return Math.max(GerberCircuitJsonProjector.#number(value), 0.000001)
    }
}

Object.freeze(GerberCircuitJsonProjector.prototype)
Object.freeze(GerberCircuitJsonProjector)
