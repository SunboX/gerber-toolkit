import { GerberCircuitJsonMacroImages } from '../convergence/GerberCircuitJsonMacroImages.mjs'
import { GerberAreaStencil } from '../core/area/GerberAreaStencil.mjs'
import { GerberBounds } from '../core/gerber/GerberBounds.mjs'
import { GerberBoundsIndex } from '../core/gerber/GerberBoundsIndex.mjs'
import { GerberPrimitiveBuilder } from '../core/gerber/GerberPrimitiveBuilder.mjs'
import { GerberScene3dDarkShapes } from './GerberScene3dDarkShapes.mjs'
import { GerberScene3dDrillGeometryBuilder } from './GerberScene3dDrillGeometryBuilder.mjs'
import { GerberScene3dDrillShape } from './GerberScene3dDrillShape.mjs'
import { GerberScene3dMiddleLine } from './GerberScene3dMiddleLine.mjs'

const MILS_PER_MM = 1000 / 25.4
/**
 * Millimeters by which copper may reach into a hole. Files round their numbers,
 * and round shapes have straight sides.
 */
const TOLERANCE = 0.0127
/** Share of a track up to which the scene leaves a piece of it out. */
const LEAST_PIECE = 0.001

/** @typedef {import('./GerberScene3dDarkShapes.mjs').DarkShape} DarkShape */
/** @typedef {import('./GerberScene3dHoleCopper.mjs').GerberScene3dHoleCopper} HoleCopper */
/** @typedef {DarkShape & { holes?: GerberScene3dDrillShape[] }} DrilledShape Dark shape with the holes to cut out of it. A stroke that names holes, or none, stays as it is otherwise. */

/**
 * Finds the strokes of a copper layer that are the copper around a hole. The
 * scene ends a track flat in front of a hole, because the pad there covers the
 * rest of it. Without such a pad the stroke itself is that copper, like the
 * pads that some files draw with a round pen. It loses nothing but the hole.
 */
export class GerberScene3dDrilledStrokes {
    /** @type {GerberBoundsIndex} */
    #holes

    /**
     * @param {import('./GerberScene3dHoles.mjs').Hole[]} holes All holes, after the pads have taken theirs.
     */
    constructor(holes) {
        // Some packages state the same hole in several files.
        const shapes = new Map()
        for (const hole of holes) {
            const { x, y, diameter, slotLength, rotationDeg } = hole
            const key = [x, y, diameter, slotLength, rotationDeg].join()
            const shape = new GerberScene3dDrillShape(hole)
            if (shape.hasPad || !shapes.has(key)) shapes.set(key, shape)
        }
        this.#holes = new GerberBoundsIndex(
            [...shapes.values()].map((hole) => ({
                hole,
                minX: hole.x - hole.reach,
                minY: hole.y - hole.reach,
                maxX: hole.x + hole.reach,
                maxY: hole.y + hole.reach
            }))
        )
    }

    /**
     * Finds the holes in the strokes of one layer.
     * @param {DarkShape[]} shapes Dark shapes of the layer.
     * @param {HoleCopper} copper Copper of the layer.
     * @returns {DrilledShape[]} The shapes, where strokes that the scene would not show well name their holes. Strokes that clear shapes have cut are without them already.
     */
    of(shapes, copper) {
        return GerberCircuitJsonMacroImages.during(() =>
            shapes.map((entry) => {
                const holes = this.#holesNear(entry.placed)
                return holes.length
                    ? {
                          ...entry,
                          ...GerberScene3dDrilledStrokes.#change(
                              entry,
                              holes,
                              copper
                          )
                      }
                    : entry
            })
        )
    }

    /**
     * Returns the holes that lie in the bounds of a stroke.
     * @param {object} placed Shape.
     * @returns {GerberScene3dDrillShape[]} None for a shape that is no stroke.
     */
    #holesNear(placed) {
        if (placed.type !== 'line' && placed.type !== 'arc') return []

        const bounds = new GerberBounds()
        GerberPrimitiveBuilder.includeBounds(bounds, placed)
        return this.#holes.near(bounds).map(({ hole }) => hole)
    }

    /**
     * Decides what the holes near a stroke change.
     * @param {DarkShape} entry Stroke.
     * @param {GerberScene3dDrillShape[]} holes Holes near it.
     * @param {HoleCopper} copper Copper of the layer.
     * @returns {{ holes: GerberScene3dDrillShape[] } | { rest: number[][][][] } | null} Holes to cut out of a whole stroke, polygons without the holes for one that clear shapes have cut, or null for a stroke that the scene shows well as it is.
     */
    static #change({ placed, rest }, holes, copper) {
        const { type, x1, y1, x2, y2, width } = placed
        const middle = GerberScene3dMiddleLine.of(placed)
        const isTrack = type === 'line' && !rest && (x1 !== x2 || y1 !== y2)
        const endsWell = (hole) =>
            GerberScene3dMiddleLine.distance(middle, [hole]) >=
                width / 2 + hole.reach ||
            GerberScene3dDrilledStrokes.#endsWell(placed, hole, copper)
        if (isTrack && holes.every(endsWell)) return null

        const met = holes.filter((hole) => {
            const spots = hole.spots()
            const distance = GerberScene3dMiddleLine.distance(middle, spots)
            return distance < width / 2 + spots[0].radius - TOLERANCE
        })
        // The scene would leave a gap in a track even if it names no holes.
        if (!met.length) return isTrack ? { holes: met } : null
        return rest
            ? GerberScene3dDrilledStrokes.#cut(rest, met)
            : { holes: met }
    }

    /**
     * Takes the holes out of what clear shapes have left of a stroke.
     * @param {number[][][][]} rest Polygons in millimeters.
     * @param {GerberScene3dDrillShape[]} holes Holes.
     * @returns {{ rest: number[][][][] } | null} Polygons beside the holes, or null when all holes are open.
     */
    static #cut(rest, holes) {
        const { inside, outside } = GerberAreaStencil.splitBy(
            rest,
            [],
            holes.map((hole) => [hole.ring()])
        )
        const covers = (polygon) =>
            GerberScene3dDarkShapes.isWider(polygon, TOLERANCE)
        return inside.some(covers)
            ? { rest: outside.filter(GerberScene3dDarkShapes.isVisible) }
            : null
    }

    /**
     * Tells whether the scene shows a track well at a hole. It leaves a gap in
     * the track there, which other copper has to cover. What it keeps must not
     * lie over the hole, unless the track ends in the pad of the hole. A track
     * that is thinner than a round hole without copper around it keeps its gap.
     * At a slot, the gap would be as long as the slot, whatever its direction.
     * @param {object} line Line.
     * @param {GerberScene3dDrillShape} hole Hole that it meets.
     * @param {HoleCopper} copper Copper of the layer.
     * @returns {boolean}
     */
    static #endsWell(line, hole, copper) {
        const { x1, y1, x2, y2, width } = line
        const gap = GerberScene3dDrilledStrokes.#gap(line, hole)
        const { corners, distance } = gap
            ? GerberScene3dDrilledStrokes.#gapSides(line, hole, gap)
            : {
                  corners: [],
                  distance:
                      GerberScene3dMiddleLine.distance(
                          GerberScene3dMiddleLine.of(line),
                          [hole]
                      ) -
                      width / 2
              }
        const endsInPad = (x, y) =>
            copper.covers(hole, [...hole.spots(), { x, y, radius: 0 }])
        return (
            ((distance > hole.reach - TOLERANCE ||
                endsInPad(x1, y1) ||
                endsInPad(x2, y2)) &&
                (!gap || copper.covers(hole, corners))) ||
            (hole.isRound && width < hole.diameter && !copper.surrounds(hole))
        )
    }

    /**
     * Describes the gap that the scene leaves in a track.
     * @param {object} line Line.
     * @param {GerberScene3dDrillShape} hole Hole in the gap.
     * @param {{ start: number, end: number }} gap Gap in shares of the length.
     * @returns {{ corners: import('./GerberScene3dDrillShape.mjs').Spot[], distance: number }} Spots around the gap, and the distance from the middle of the hole to the copper beside it.
     */
    static #gapSides({ x1, y1, x2, y2, width }, hole, gap) {
        const half = width / 2
        const [runX, runY] = [x2 - x1, y2 - y1]
        const length = Math.hypot(runX, runY)
        const [toX, toY] = [hole.x - x1, hole.y - y1]
        const along = (toX * runX + toY * runY) / length
        const beside = Math.abs(toX * runY - toY * runX) / length
        const corners = []
        let distance = Infinity
        for (const [share, isLost, x, y] of [
            [gap.start, gap.start <= LEAST_PIECE, x1, y1],
            [gap.end, gap.end >= 1 - LEAST_PIECE, x2, y2]
        ]) {
            // Without a piece on this side, the gap holds the round end too.
            if (isLost) {
                corners.push({ x, y, radius: half })
                continue
            }
            distance = Math.min(
                distance,
                Math.hypot(share * length - along, Math.max(beside - half, 0))
            )
            for (const side of [half / length, -half / length]) {
                corners.push({
                    x: x1 + share * runX - side * runY,
                    y: y1 + share * runY + side * runX,
                    radius: 0
                })
            }
        }
        return { corners, distance }
    }

    /**
     * Resolves the part of a track that the scene leaves out at a hole.
     * @param {object} line Line.
     * @param {GerberScene3dDrillShape} hole Hole.
     * @returns {{ start: number, end: number } | null} Shares of its length, or null for none.
     */
    static #gap({ x1, y1, x2, y2, width }, hole) {
        return GerberScene3dDrillGeometryBuilder.trackGap(
            {
                x1: x1 * MILS_PER_MM,
                y1: y1 * MILS_PER_MM,
                x2: x2 * MILS_PER_MM,
                y2: y2 * MILS_PER_MM,
                width: width * MILS_PER_MM
            },
            {
                x: hole.x * MILS_PER_MM,
                y: hole.y * MILS_PER_MM,
                diameter: hole.reach * 2 * MILS_PER_MM,
                slotLength: null,
                hasCopperAnnulus: hole.hasPad
            }
        )
    }
}
