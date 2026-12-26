import { GerberScene3dCoordinateMapper } from './GerberScene3dCoordinateMapper.mjs'
import { GerberScene3dDrillShape } from './GerberScene3dDrillShape.mjs'
import { GerberScene3dPadOutlines } from './GerberScene3dPadOutlines.mjs'
import { GerberScene3dRounding } from './GerberScene3dRounding.mjs'

const MILS_PER_MM = 1000 / 25.4
const SHAPE_CIRCLE = 1
const SHAPE_RECT = 2
const HOLE_SHAPE_SLOT = 2

/**
 * Builds the pads of a scene. Positions are in mils, and angles belong to the
 * mirrored Y axis of the scene.
 */
export class GerberScene3dPadBuilder {
    /**
     * Builds the pad of a flash.
     * @param {object} primitive Flash.
     * @param {object} context Data that all flashes of a layer share.
     * @param {'top' | 'bottom' | 'both'} context.side Side of their copper.
     * @param {import('./GerberScene3dHoles.mjs').GerberScene3dHoles} context.holes Holes that have no pad yet.
     * @param {import('./GerberScene3dPadOutlines.mjs').GerberScene3dPadOutlines} context.outlines Outlines of flashes.
     * @param {object} context.board Board metadata.
     * @param {number[][][][] | null} [rest] Polygons in millimeters that clear shapes have left of the flash, or null for a whole one.
     * @returns {object | null} Pad, or null for a flash without an area.
     */
    static fromFlash(primitive, { side, holes, outlines, board }, rest = null) {
        const shape =
            (!rest && GerberScene3dPadBuilder.#standardShape(primitive)) ||
            GerberScene3dPadBuilder.#outlineShape(
                rest
                    ? GerberScene3dPadOutlines.ofRest(rest, primitive)
                    : outlines.of(primitive)
            )
        if (!(shape?.width > 0 && shape.height > 0)) return null

        const hole = holes.take(
            primitive.x,
            primitive.y,
            Math.max(shape.width, shape.height)
        )
        const mil = GerberScene3dPadBuilder.#mil
        const width = mil(shape.width)
        const height = mil(shape.height)
        return {
            ...GerberScene3dPadBuilder.#place(primitive, shape.offset, board),
            rotation: GerberScene3dCoordinateMapper.rotation(shape.rotation),
            shapeTop: shape.code,
            shapeBottom: shape.code,
            hasSolderMask: true,
            isPlated: hole?.plated === true,
            ...(side === 'bottom' ? {} : { sizeTopX: width, sizeTopY: height }),
            ...(side === 'top'
                ? {}
                : { sizeBottomX: width, sizeBottomY: height }),
            ...shape.fields,
            ...(hole
                ? GerberScene3dPadBuilder.#holeFields(hole, shape.offset)
                : {})
        }
    }

    /**
     * Builds a pad without copper for a hole that lies beside all flashes.
     * @param {import('./GerberScene3dHoles.mjs').Hole} hole Hole.
     * @param {object} board Board metadata.
     * @param {import('./GerberScene3dHoleCopper.mjs').GerberScene3dHoleCopper[]} copper Copper of all layers.
     * @returns {object}
     */
    static fromHole(hole, board, copper) {
        return {
            ...GerberScene3dPadBuilder.#place(hole, [0, 0], board),
            rotation: 0,
            shapeTop: SHAPE_CIRCLE,
            shapeBottom: SHAPE_CIRCLE,
            hasTopSolderMaskOpening: false,
            hasBottomSolderMaskOpening: false,
            isPlated: hole.plated,
            ...GerberScene3dPadBuilder.#holeFields(hole, [0, 0]),
            ...(GerberScene3dPadBuilder.#isBarrel(hole, copper)
                ? { barrelOnly: true }
                : {})
        }
    }

    /**
     * Tells whether a slot without a pad has a plated wall, because it lies in
     * drawn copper. Every plated round hole gets a barrel among the vias.
     * @param {import('./GerberScene3dHoles.mjs').Hole} hole Hole.
     * @param {import('./GerberScene3dHoleCopper.mjs').GerberScene3dHoleCopper[]} copper Copper of all layers.
     * @returns {boolean}
     */
    static #isBarrel(hole, copper) {
        if (!hole.plated || !GerberScene3dPadBuilder.#isSlot(hole)) return false
        const shape = new GerberScene3dDrillShape(hole)
        return copper.some((layer) => layer.surrounds(shape))
    }

    /**
     * Tells whether a hole is longer than wide.
     * @param {import('./GerberScene3dHoles.mjs').Hole} hole Hole.
     * @returns {boolean}
     */
    static #isSlot({ slotLength, diameter }) {
        return slotLength > diameter
    }

    /**
     * Describes the shapes that a scene pad states by its size.
     * @param {object} primitive Flash.
     * @returns {object | null} Null for shapes that need an outline.
     */
    static #standardShape(primitive) {
        if (primitive?.hole) return null
        if (primitive?.shape === 'circle') {
            const size = Number(primitive.diameter)
            return {
                width: size,
                height: size,
                code: SHAPE_CIRCLE,
                rotation: 0,
                offset: [0, 0],
                fields: {}
            }
        }
        if (primitive?.shape === 'rect' || primitive?.shape === 'obround') {
            return {
                width: Number(primitive.width),
                height: Number(primitive.height),
                code: SHAPE_RECT,
                rotation:
                    Number(primitive.rotation || 0) +
                    Number(primitive.transform?.rotation || 0),
                offset: [0, 0],
                fields:
                    primitive.shape === 'obround'
                        ? {
                              hasRoundedRect: true,
                              cornerRadiusTop: 50,
                              cornerRadiusBottom: 50
                          }
                        : {}
            }
        }
        return null
    }

    /**
     * Describes any other shape by its outline.
     * @param {import('./GerberScene3dPadOutlines.mjs').PadOutline | null} outline Outline of the flash.
     * @returns {object | null} Null for a flash without an area.
     */
    static #outlineShape(outline) {
        return (
            outline && {
                width: outline.width,
                height: outline.height,
                code: SHAPE_RECT,
                rotation: 0,
                offset: outline.offset,
                fields: outline.regions
                    ? { outlineRegions: outline.regions }
                    : {}
            }
        )
    }

    /**
     * Places a pad on the board.
     * @param {{ x: number, y: number }} origin Origin in millimeters.
     * @param {number[]} offset Distance of the pad from its origin.
     * @param {object} board Board metadata.
     * @returns {{ x: number, y: number }}
     */
    static #place(origin, [offsetX, offsetY], board) {
        const mil = GerberScene3dPadBuilder.#mil
        return {
            x: mil(origin.x + offsetX),
            y: GerberScene3dCoordinateMapper.y(mil(origin.y + offsetY), board)
        }
    }

    /**
     * Describes the hole of a pad. Its place and its turn are stated in the
     * axes of the board.
     * @param {import('./GerberScene3dHoles.mjs').Hole} hole Hole at the origin of the flash.
     * @param {number[]} offset Distance of the pad from the origin.
     * @returns {object}
     */
    static #holeFields(hole, [offsetX, offsetY]) {
        const mil = GerberScene3dPadBuilder.#mil
        return {
            holeDiameter: mil(hole.diameter),
            holeShape: GerberScene3dPadBuilder.#isSlot(hole)
                ? HOLE_SHAPE_SLOT
                : null,
            holeSlotLength: hole.slotLength ? mil(hole.slotLength) : null,
            holeRotation: GerberScene3dCoordinateMapper.rotation(
                hole.rotationDeg
            ),
            ...(offsetX || offsetY
                ? { holeOffsetX: mil(-offsetX), holeOffsetY: mil(offsetY) }
                : {})
        }
    }

    /**
     * Converts millimeters to mils.
     * @param {number} value Value in millimeters.
     * @returns {number}
     */
    static #mil(value) {
        return GerberScene3dRounding.round(Number(value || 0) * MILS_PER_MM)
    }
}
