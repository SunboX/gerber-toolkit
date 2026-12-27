import { GerberMaskOpeningClassifier } from './core/gerber/GerberMaskOpeningClassifier.mjs'
import { GerberScene3dLayerClassifier } from './scene3d/GerberScene3dLayerClassifier.mjs'
import { GerberScene3dCoordinateMapper } from './scene3d/GerberScene3dCoordinateMapper.mjs'
import { GerberScene3dArcGeometry } from './scene3d/GerberScene3dArcGeometry.mjs'
import { GerberScene3dDarkShapes } from './scene3d/GerberScene3dDarkShapes.mjs'
import { GerberScene3dSilkscreenCutoutBuilder } from './scene3d/GerberScene3dSilkscreenCutoutBuilder.mjs'
import { GerberScene3dDrillGeometryBuilder } from './scene3d/GerberScene3dDrillGeometryBuilder.mjs'
import { GerberScene3dDrilledStrokes } from './scene3d/GerberScene3dDrilledStrokes.mjs'
import { GerberScene3dHoleCopper } from './scene3d/GerberScene3dHoleCopper.mjs'
import { GerberScene3dHoles } from './scene3d/GerberScene3dHoles.mjs'
import { GerberScene3dOutlineContourResolver } from './scene3d/GerberScene3dOutlineContourResolver.mjs'
import { GerberScene3dPadBuilder } from './scene3d/GerberScene3dPadBuilder.mjs'
import { GerberScene3dPadOutlines } from './scene3d/GerberScene3dPadOutlines.mjs'
import { GerberScene3dRounding } from './scene3d/GerberScene3dRounding.mjs'
import { GerberScene3dSilkscreenShapes } from './scene3d/GerberScene3dSilkscreenShapes.mjs'
export { PcbScene3dModelRegistry } from './scene3d/PcbScene3dModelRegistry.mjs'

const MILS_PER_MM = 1000 / 25.4
const DEFAULT_BOARD_THICKNESS_MIL = 63

/**
 * Builds data-only 3D scene descriptions for Gerber fabrication documents.
 */
export class PcbScene3dBuilder {
    /**
     * Builds a deterministic bare-board scene description.
     * @param {object} documentModel Normalized Gerber PCB document.
     * @param {{ boardThicknessMil?: number }} [options] Scene build options.
     * @returns {object}
     */
    static build(documentModel, options = {}) {
        const layers = PcbScene3dBuilder.#fabricationLayers(documentModel)
        const outline = GerberScene3dOutlineContourResolver.resolve(layers)
        const bounds =
            outline.bounds ||
            PcbScene3dBuilder.#resolveBounds(documentModel, layers)
        const board = PcbScene3dBuilder.#buildBoard(
            bounds,
            outline.segments,
            outline.cutouts,
            Number(options.boardThicknessMil || DEFAULT_BOARD_THICKNESS_MIL)
        )
        const detail = PcbScene3dBuilder.#buildDetail(layers, board)

        return {
            sourceFormat: 'gerber',
            coordinateSystem: 'gerber-3d-y-up',
            board,
            layers: GerberScene3dLayerClassifier.buildLayerSummary(layers),
            components: [],
            pads: detail.pads,
            tracks: detail.tracks,
            vias: detail.vias,
            zones: detail.polygons,
            texts: [],
            externalPlacements: [],
            boardAssemblyModel: null,
            detail,
            externalModels: []
        }
    }

    /**
     * Resolves source fabrication layers from a document.
     * @param {object} documentModel Normalized Gerber PCB document.
     * @returns {object[]}
     */
    static #fabricationLayers(documentModel) {
        return Array.isArray(documentModel?.pcb?.fabrication?.layers)
            ? documentModel.pcb.fabrication.layers
            : []
    }

    /**
     * Builds board metadata in viewer scene units.
     * @param {{ minX: number, minY: number, maxX: number, maxY: number }} bounds Board bounds in mm.
     * @param {object[]} outlineSegments Board outline source segments.
     * @param {{ x: number, y: number }[][]} outlineCutouts Board cutout source contours.
     * @param {number} thicknessMil Board thickness in mils.
     * @returns {object}
     */
    static #buildBoard(bounds, outlineSegments, outlineCutouts, thicknessMil) {
        const minX = PcbScene3dBuilder.#mmToMil(bounds.minX)
        const minY = PcbScene3dBuilder.#mmToMil(bounds.minY)
        const maxX = PcbScene3dBuilder.#mmToMil(bounds.maxX)
        const maxY = PcbScene3dBuilder.#mmToMil(bounds.maxY)
        const widthMil = Math.max(maxX - minX, 1)
        const heightMil = Math.max(maxY - minY, 1)

        const board = {
            widthMil: PcbScene3dBuilder.#roundMil(widthMil),
            heightMil: PcbScene3dBuilder.#roundMil(heightMil),
            thicknessMil: Number.isFinite(thicknessMil)
                ? thicknessMil
                : DEFAULT_BOARD_THICKNESS_MIL,
            minX: PcbScene3dBuilder.#roundMil(minX),
            minY: PcbScene3dBuilder.#roundMil(minY),
            centerX: PcbScene3dBuilder.#roundMil(minX + widthMil / 2),
            centerY: PcbScene3dBuilder.#roundMil(minY + heightMil / 2),
            segments: [],
            cutouts: []
        }

        board.segments = PcbScene3dBuilder.#mapBoardSegments(
            outlineSegments,
            board
        )
        board.cutouts = PcbScene3dBuilder.#mapBoardCutouts(
            outlineCutouts,
            board
        )
        return board
    }

    /**
     * Resolves board bounds from outline layers or document fallback bounds.
     * @param {object} documentModel Normalized Gerber PCB document.
     * @param {object[]} layers Fabrication layers.
     * @returns {{ minX: number, minY: number, maxX: number, maxY: number }}
     */
    static #resolveBounds(documentModel, layers) {
        const outlineBounds = PcbScene3dBuilder.#layerBounds(
            layers.filter((layer) =>
                GerberScene3dLayerClassifier.isBoardOutline(layer)
            )
        )
        if (outlineBounds) {
            return outlineBounds
        }

        const sourceBounds = documentModel?.pcb?.bounds || {}
        return {
            minX: Number(sourceBounds.minX || 0),
            minY: Number(sourceBounds.minY || 0),
            maxX: Number(sourceBounds.maxX || sourceBounds.minX || 1),
            maxY: Number(sourceBounds.maxY || sourceBounds.minY || 1)
        }
    }

    /**
     * Resolves aggregate bounds for source layers.
     * @param {object[]} layers Fabrication layers.
     * @returns {{ minX: number, minY: number, maxX: number, maxY: number } | null}
     */
    static #layerBounds(layers) {
        return (layers || []).reduce((bounds, layer) => {
            if (!PcbScene3dBuilder.#hasLayerGeometry(layer)) {
                return bounds
            }

            const candidate = layer?.bounds
            if (!candidate) {
                return bounds
            }

            return PcbScene3dBuilder.#mergeBounds(bounds, {
                minX: Number(candidate.minX),
                minY: Number(candidate.minY),
                maxX: Number(candidate.maxX),
                maxY: Number(candidate.maxY)
            })
        }, null)
    }

    /**
     * Returns true when a layer contains geometry that can justify its bounds.
     * @param {object} layer Source layer.
     * @returns {boolean}
     */
    static #hasLayerGeometry(layer) {
        return Boolean(
            (Array.isArray(layer?.primitives) && layer.primitives.length) ||
            (Array.isArray(layer?.drills) && layer.drills.length)
        )
    }

    /**
     * Merges two bounds objects.
     * @param {object | null} bounds Existing bounds.
     * @param {object} candidate Candidate bounds.
     * @returns {object | null}
     */
    static #mergeBounds(bounds, candidate) {
        if (
            !Number.isFinite(candidate.minX) ||
            !Number.isFinite(candidate.minY) ||
            !Number.isFinite(candidate.maxX) ||
            !Number.isFinite(candidate.maxY)
        ) {
            return bounds
        }

        if (!bounds) {
            return { ...candidate }
        }

        return {
            minX: Math.min(bounds.minX, candidate.minX),
            minY: Math.min(bounds.minY, candidate.minY),
            maxX: Math.max(bounds.maxX, candidate.maxX),
            maxY: Math.max(bounds.maxY, candidate.maxY)
        }
    }

    /**
     * Maps source outline segments into scene board coordinates.
     * @param {object[]} outlineSegments Board outline source segments.
     * @param {object} board Board metadata.
     * @returns {object[]}
     */
    static #mapBoardSegments(outlineSegments, board) {
        return (outlineSegments || []).map((segment) =>
            segment?.type === 'arc'
                ? PcbScene3dBuilder.#mapOutlineArc(segment, board)
                : PcbScene3dBuilder.#mapLine(segment, board)
        )
    }

    /**
     * Maps source cutout contours into scene board coordinates.
     * @param {{ x: number, y: number }[][]} outlineCutouts Source cutouts.
     * @param {object} board Board metadata.
     * @returns {{ points: { x?: number, y?: number }[] }[]}
     */
    static #mapBoardCutouts(outlineCutouts, board) {
        return (outlineCutouts || []).map((points) => ({
            points: GerberScene3dCoordinateMapper.points(
                points.map((point) => ({
                    x: PcbScene3dBuilder.#mmToMil(point.x),
                    y: PcbScene3dBuilder.#mmToMil(point.y)
                })),
                board
            )
        }))
    }

    /**
     * Builds scene detail from fabrication layers.
     * @param {object[]} layers Fabrication layers.
     * @param {object} board Board metadata.
     * @returns {object}
     */
    static #buildDetail(layers, board) {
        const mask = GerberMaskOpeningClassifier.build(layers)
        const holes = new GerberScene3dHoles(layers)
        const outlines = new GerberScene3dPadOutlines()
        const detail = {
            pads: [],
            tracks: [],
            arcs: [],
            fills: [],
            vias: [],
            polygons: [],
            copperTexts: [],
            silkscreen: {
                top: GerberScene3dSilkscreenCutoutBuilder.emptySide(),
                bottom: GerberScene3dSilkscreenCutoutBuilder.emptySide()
            }
        }

        const copper = (layers || [])
            .filter(GerberScene3dLayerClassifier.isCopperLayer)
            .map((layer) => {
                const shapes = GerberScene3dDarkShapes.of(layer.primitives)
                return {
                    layer,
                    shapes,
                    holeCopper: new GerberScene3dHoleCopper(shapes),
                    context: {
                        side: GerberScene3dLayerClassifier.layerSide(layer),
                        holes,
                        outlines,
                        mask,
                        board
                    }
                }
            })
        for (const { shapes, context } of copper) {
            PcbScene3dBuilder.#appendPads(detail, shapes, context)
        }
        const holeCopper = copper.map((entry) => entry.holeCopper)
        detail.pads.push(
            ...holes
                .rest()
                .map((hole) =>
                    GerberScene3dPadBuilder.fromHole(hole, board, holeCopper)
                )
        )

        // All pads have their holes now, which decide how a stroke ends.
        const strokes = new GerberScene3dDrilledStrokes(holes.all)
        const rings = new Map()
        for (const { layer, shapes, holeCopper, context } of copper) {
            for (const entry of strokes.of(shapes, holeCopper)) {
                PcbScene3dBuilder.#appendCopperShape(detail, entry, layer, {
                    ...context,
                    rings
                })
            }
        }
        for (const layer of layers || []) {
            if (GerberScene3dLayerClassifier.isSilkscreenLayer(layer)) {
                PcbScene3dBuilder.#appendSilkscreenLayer(detail, layer, board)
            }
        }
        GerberScene3dDrillGeometryBuilder.apply(detail, (hole, side) =>
            PcbScene3dBuilder.#isTented(hole, side, mask, board)
        )
        GerberScene3dSilkscreenCutoutBuilder.apply(detail)
        return detail
    }

    /**
     * Checks whether the solder mask covers a round plated hole. Without a mask
     * file, all copper is bare.
     * @param {{ x: number, y: number, diameter: number }} hole Hole in scene units.
     * @param {'top' | 'bottom'} side Board side.
     * @param {GerberMaskOpeningClassifier} mask Solder mask.
     * @param {object} board Board metadata.
     * @returns {boolean}
     */
    static #isTented({ x, y, diameter }, side, mask, board) {
        const source = {
            x: x / MILS_PER_MM,
            y: GerberScene3dCoordinateMapper.y(y, board) / MILS_PER_MM,
            diameter: diameter / MILS_PER_MM
        }
        return mask.hasMask(side) && !mask.isOpenOver(source, side)
    }

    /**
     * Appends the pads of one copper layer.
     * @param {object} detail Scene detail accumulator.
     * @param {import('./scene3d/GerberScene3dDarkShapes.mjs').DarkShape[]} shapes Dark shapes of the layer.
     * @param {{ side: 'top' | 'bottom' | 'both', holes: GerberScene3dHoles, outlines: GerberScene3dPadOutlines, mask: GerberMaskOpeningClassifier, board: object }} context Data that all shapes of the layer share.
     * @returns {void}
     */
    static #appendPads(detail, shapes, context) {
        const { side, mask } = context
        for (const { shape, placed, rest } of shapes) {
            if (placed?.type !== 'flash') continue
            const pad = GerberScene3dPadBuilder.fromFlash(placed, context, rest)
            if (pad) {
                detail.pads.push({
                    ...pad,
                    ...PcbScene3dBuilder.#maskFields(shape, rest, side, mask)
                })
            }
        }
    }

    /**
     * Appends one stroke or region to the matching detail collection. A stroke
     * of which clear shapes have cut something off is an area.
     * @param {object} detail Scene detail accumulator.
     * @param {import('./scene3d/GerberScene3dDrilledStrokes.mjs').DrilledShape} entry Dark shape. Pads are left out.
     * @param {object} layer Source layer.
     * @param {{ side: 'top' | 'bottom' | 'both', mask: GerberMaskOpeningClassifier, board: object, rings: Map<object, object[]> }} context Data that all shapes share, and the outlines of the holes that were needed so far.
     * @returns {void}
     */
    static #appendCopperShape(
        detail,
        { shape, placed, rest, holes },
        layer,
        { side, mask, board, rings }
    ) {
        if (placed?.type === 'flash') return

        if (rest) {
            for (const polygon of rest) {
                const opening = mask.isBare(shape, side, [polygon])
                    ? { solderMaskOpening: true }
                    : {}
                detail.polygons.push({
                    ...PcbScene3dBuilder.#mapPolygon(polygon, layer, board),
                    ...opening
                })
            }
            return
        }

        const opening = mask.isBare(shape, side)
            ? { solderMaskOpening: true }
            : {}
        const drilled = holes
            ? { holes: PcbScene3dBuilder.#mapHoles(holes, rings, board) }
            : {}
        if (placed?.type === 'line') {
            detail.tracks.push({
                ...PcbScene3dBuilder.#mapTrack(placed, layer, board),
                ...opening,
                ...drilled
            })
        } else if (placed?.type === 'arc') {
            detail.arcs.push({
                ...PcbScene3dBuilder.#mapCopperArc(placed, layer, board),
                ...opening,
                ...drilled
            })
        } else if (placed?.type === 'region') {
            detail.polygons.push({
                ...PcbScene3dBuilder.#mapRegion(placed, layer, board),
                ...opening
            })
        }
    }

    /**
     * States for every side of a pad with a mask file whether it is bare.
     * @param {object} primitive Source flash.
     * @param {number[][][][] | null} rest Polygons in mm that clear shapes have left of it, or null for a whole pad.
     * @param {'top' | 'bottom' | 'both'} side Side of its copper.
     * @param {GerberMaskOpeningClassifier} mask Solder mask.
     * @returns {{ hasTopSolderMaskOpening?: boolean, hasBottomSolderMaskOpening?: boolean }}
     */
    static #maskFields(primitive, rest, side, mask) {
        const fields = {}
        if (side !== 'bottom' && mask.hasMask('top')) {
            fields.hasTopSolderMaskOpening = mask.isBare(primitive, 'top', rest)
        }
        if (side !== 'top' && mask.hasMask('bottom')) {
            fields.hasBottomSolderMaskOpening = mask.isBare(
                primitive,
                'bottom',
                rest
            )
        }
        return fields
    }

    /**
     * Appends the silkscreen of one layer.
     * @param {object} detail Scene detail accumulator.
     * @param {object} layer Source layer.
     * @param {object} board Board metadata.
     * @returns {void}
     */
    static #appendSilkscreenLayer(detail, layer, board) {
        const side = GerberScene3dLayerClassifier.layerSide(layer)
        const targets =
            side === 'bottom'
                ? [detail.silkscreen.bottom]
                : side === 'top'
                  ? [detail.silkscreen.top]
                  : [detail.silkscreen.top, detail.silkscreen.bottom]

        for (const { shape, image } of GerberScene3dSilkscreenShapes.of(
            layer.primitives
        )) {
            for (const target of targets) {
                PcbScene3dBuilder.#appendSilkscreenShape(
                    target,
                    shape,
                    image,
                    board
                )
            }
        }
    }

    /**
     * Appends one silkscreen shape to one side. Pieces of a stroke say so, and
     * a viewer draws them exactly as wide as whole strokes.
     * @param {object} sideDetail Silkscreen side accumulator.
     * @param {object} shape Line, arc, or region.
     * @param {number[][][][] | null} image Polygons in mm that show the shape instead.
     * @param {object} board Board metadata.
     * @returns {void}
     */
    static #appendSilkscreenShape(sideDetail, shape, image, board) {
        if (image) {
            const origin = ['line', 'arc'].includes(shape?.type)
                ? { isStroke: true }
                : {}
            for (const polygon of image) {
                sideDetail.fills.push({
                    ...PcbScene3dBuilder.#mapPolygon(polygon, null, board),
                    ...origin
                })
            }
        } else if (shape?.type === 'line') {
            sideDetail.tracks.push(PcbScene3dBuilder.#mapLine(shape, board))
        } else if (shape?.type === 'arc') {
            sideDetail.arcs.push(
                PcbScene3dBuilder.#mapCopperArc(shape, null, board)
            )
        } else if (shape?.type === 'region') {
            sideDetail.fills.push(
                PcbScene3dBuilder.#mapRegion(shape, null, board)
            )
        }
    }

    /**
     * Maps one line-like primitive to a scene line.
     * @param {object} primitive Source primitive.
     * @param {object} board Board metadata.
     * @returns {object}
     */
    static #mapLine(primitive, board) {
        return GerberScene3dCoordinateMapper.line(
            {
                type: 'line',
                x1: PcbScene3dBuilder.#mmToMil(primitive.x1),
                y1: PcbScene3dBuilder.#mmToMil(primitive.y1),
                x2: PcbScene3dBuilder.#mmToMil(primitive.x2),
                y2: PcbScene3dBuilder.#mmToMil(primitive.y2),
                width: PcbScene3dBuilder.#mmToMil(primitive.width || 0)
            },
            board
        )
    }

    /**
     * Maps one copper track primitive.
     * @param {object} primitive Source primitive.
     * @param {object} layer Source layer.
     * @param {object} board Board metadata.
     * @returns {object}
     */
    static #mapTrack(primitive, layer, board) {
        return {
            ...PcbScene3dBuilder.#mapLine(primitive, board),
            layerId: GerberScene3dLayerClassifier.layerId(layer),
            hasSolderMask: true
        }
    }

    /**
     * Maps an outline arc primitive.
     * @param {object} primitive Source primitive.
     * @param {object} board Board metadata.
     * @returns {object}
     */
    static #mapOutlineArc(primitive, board) {
        const center = PcbScene3dBuilder.#outlineArcCenter(primitive)
        return GerberScene3dCoordinateMapper.line(
            {
                type: 'arc',
                x1: PcbScene3dBuilder.#mmToMil(primitive.x1),
                y1: PcbScene3dBuilder.#mmToMil(primitive.y1),
                x2: PcbScene3dBuilder.#mmToMil(primitive.x2),
                y2: PcbScene3dBuilder.#mmToMil(primitive.y2),
                cx: PcbScene3dBuilder.#mmToMil(center.x),
                cy: PcbScene3dBuilder.#mmToMil(center.y),
                radius: PcbScene3dBuilder.#mmToMil(center.radius),
                ...PcbScene3dBuilder.#arcAngles(primitive, center)
            },
            board
        )
    }

    /**
     * Resolves an outline arc center from precomputed or primitive fields.
     * @param {object} primitive Source primitive.
     * @returns {{ x: number, y: number, radius: number }}
     */
    static #outlineArcCenter(primitive) {
        const center = {
            x: Number(primitive?.cx),
            y: Number(primitive?.cy),
            radius: Number(primitive?.radius)
        }
        return Number.isFinite(center.x + center.y + center.radius)
            ? center
            : GerberScene3dArcGeometry.center(primitive)
    }

    /**
     * Maps a copper or silkscreen arc primitive.
     * @param {object} primitive Source primitive.
     * @param {object} [layer] Source layer.
     * @param {object} board Board metadata.
     * @returns {object}
     */
    static #mapCopperArc(primitive, layer = null, board) {
        const center = GerberScene3dArcGeometry.center(primitive)

        return GerberScene3dCoordinateMapper.line(
            {
                type: 'arc',
                x: PcbScene3dBuilder.#mmToMil(center.x),
                y: PcbScene3dBuilder.#mmToMil(center.y),
                radius: PcbScene3dBuilder.#mmToMil(center.radius),
                ...PcbScene3dBuilder.#arcAngles(primitive, center),
                width: PcbScene3dBuilder.#mmToMil(primitive.width || 0),
                ...(layer
                    ? {
                          layerId: GerberScene3dLayerClassifier.layerId(layer),
                          hasSolderMask: true
                      }
                    : {})
            },
            board
        )
    }

    /**
     * Resolves the angles of an arc in the axes of a scene.
     * @param {object} primitive Source primitive.
     * @param {{ x: number, y: number }} center Center of the arc.
     * @returns {{ startAngle: number, endAngle: number, sweepAngle: number }} Degrees.
     */
    static #arcAngles(primitive, center) {
        const angle = (x, y) =>
            GerberScene3dArcGeometry.angleDeg(
                Number(x || 0) - center.x,
                Number(y || 0) - center.y
            )
        return GerberScene3dCoordinateMapper.arcAngles(
            angle(primitive.x1, primitive.y1),
            angle(primitive.x2, primitive.y2),
            primitive.clockwise === true
        )
    }

    /**
     * Maps one region primitive to a polygon detail record.
     * @param {object} primitive Source primitive.
     * @param {object} [layer] Source layer.
     * @param {object} board Board metadata.
     * @returns {object}
     */
    static #mapRegion(primitive, layer = null, board) {
        return {
            type: 'polygon',
            points: GerberScene3dCoordinateMapper.points(
                (primitive.points || []).map((point) => ({
                    x: PcbScene3dBuilder.#mmToMil(point.x),
                    y: PcbScene3dBuilder.#mmToMil(point.y)
                })),
                board
            ),
            ...(layer
                ? {
                      layerId: GerberScene3dLayerClassifier.layerId(layer),
                      hasSolderMask: true
                  }
                : {})
        }
    }

    /**
     * Maps one polygon with its holes to a polygon detail record.
     * @param {number[][][]} polygon Closed rings in mm, the outline first.
     * @param {object | null} layer Source layer.
     * @param {object} board Board metadata.
     * @returns {object}
     */
    static #mapPolygon(polygon, layer, board) {
        const [points, ...holes] = polygon.map((ring) =>
            PcbScene3dBuilder.#mapRing(ring, board)
        )
        return {
            ...PcbScene3dBuilder.#mapRegion({}, layer, board),
            points,
            ...(holes.length ? { holes } : {})
        }
    }

    /**
     * Maps the outlines of holes. Strokes at the same hole share its outline.
     * @param {import('./scene3d/GerberScene3dDrillShape.mjs').GerberScene3dDrillShape[]} holes Holes.
     * @param {Map<object, object[]>} rings Outlines that were needed so far.
     * @param {object} board Board metadata.
     * @returns {{ x: number, y: number }[][]}
     */
    static #mapHoles(holes, rings, board) {
        return holes.map((hole) => {
            if (!rings.has(hole)) {
                rings.set(hole, PcbScene3dBuilder.#mapRing(hole.ring(), board))
            }
            return rings.get(hole)
        })
    }

    /**
     * Maps one ring into scene board coordinates.
     * @param {number[][]} ring Closed ring in mm.
     * @param {object} board Board metadata.
     * @returns {{ x: number, y: number }[]}
     */
    static #mapRing(ring, board) {
        return ring.map(([x, y]) => ({
            x: PcbScene3dBuilder.#mmToMil(x),
            y: GerberScene3dCoordinateMapper.y(
                PcbScene3dBuilder.#mmToMil(y),
                board
            )
        }))
    }

    /**
     * Converts millimeters to mils with deterministic rounding.
     * @param {number} value Value in mm.
     * @returns {number}
     */
    static #mmToMil(value) {
        return PcbScene3dBuilder.#roundMil(Number(value || 0) * MILS_PER_MM)
    }

    /**
     * Rounds a scene-unit number.
     * @param {number} value Numeric value.
     * @returns {number}
     */
    static #roundMil(value) {
        return GerberScene3dRounding.round(Number(value || 0))
    }
}

/**
 * Async preparation facade matching the existing toolkit scene3d contract.
 */
export class PcbScene3dScenePreparator {
    /**
     * Prepares a scene description.
     * @param {object} documentModel Normalized Gerber PCB document.
     * @param {object} [options] Preparation options.
     * @returns {Promise<object>}
     */
    static async prepare(documentModel, options = {}) {
        return PcbScene3dBuilder.build(documentModel, options)
    }

    /**
     * Returns the part of a document that its scene is built from. An app that
     * prepares scenes in a worker has to copy the document there, and inner
     * copper and drawings are often the larger part of it. These layers keep
     * their names, but not their shapes.
     * @param {object} documentModel Normalized Gerber PCB document.
     * @returns {object} Document for `prepare`. It shares its data with the original.
     */
    static sceneDocument(documentModel) {
        const layers = documentModel?.pcb?.fabrication?.layers
        if (!Array.isArray(layers)) return documentModel

        return {
            ...documentModel,
            pcb: {
                ...documentModel.pcb,
                fabrication: {
                    ...documentModel.pcb.fabrication,
                    layers: layers.map((layer) =>
                        GerberScene3dLayerClassifier.isSceneLayer(layer)
                            ? layer
                            : { ...layer, primitives: [] }
                    )
                }
            }
        }
    }
}
