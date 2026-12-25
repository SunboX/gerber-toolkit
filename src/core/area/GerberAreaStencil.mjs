import { GerberAreaDrawing } from './GerberAreaDrawing.mjs'
import { GerberAreaEdges } from './GerberAreaEdges.mjs'
import { GerberAreaFrame } from './GerberAreaFrame.mjs'
import { GerberAreaGrid } from './GerberAreaGrid.mjs'
import { GerberAreaNoder } from './GerberAreaNoder.mjs'
import { GerberAreaRings } from './GerberAreaRings.mjs'
import { GerberAreaSweep } from './GerberAreaSweep.mjs'

// A box with this many edges is not divided any further.
const SMALL_BOX = 96
const DEEPEST_BOX = 40
// A cut that leaves more edges than this on both sides together saves nothing.
const WORTHWHILE = 1.5
// Places tried for a cut, as shares of the edges on its lower side.
const CUT_SHARES = [0.5, 0.45, 0.55, 0.4, 0.6, 0.35, 0.65, 0.3, 0.7]
const CUT_SAMPLES = 200
// The reduced openings end this far beside an image, so that rounding there
// does not reach it.
const MARGIN = 4

/**
 * Splits many images by the same openings. The openings are sorted into boxes
 * once. Every image then only meets the part of them that lies near it, no
 * matter how many there are or how large a single one is.
 */
export class GerberAreaStencil {
    #root = null

    /** @param {number[][][][]} openings Polygons in millimeters. */
    constructor(openings) {
        const drawing = new GerberAreaDrawing()
        drawing.add(openings, false)
        const edges = drawing.edges()
        const sweep = new GerberAreaSweep(GerberAreaNoder.split(edges))
        edges.release()
        const border = sweep.mark(GerberAreaSweep.COVERED).outline()
        sweep.release()
        if (!border.count) return
        const bounds = GerberAreaStencil.#bounds(border)
        this.#root = GerberAreaStencil.#divide(border, bounds, 0)
    }

    /**
     * Splits an image into the parts inside and outside the openings. An image
     * that lies completely on one side is returned as it is.
     * @param {number[][][][]} image Polygons in millimeters.
     * @returns {{ inside: number[][][][], outside: number[][][][] }} Both parts.
     */
    split(image) {
        return GerberAreaStencil.splitBy(image, [this])
    }

    /**
     * Splits an image by the openings of several stencils and by further ones
     * that are not worth a stencil. An image that lies completely on one side
     * of the stencils is returned as it is.
     * @param {number[][][][]} image Polygons in millimeters.
     * @param {GerberAreaStencil[]} stencils Stencils.
     * @param {number[][][][]} [openings] Further openings in millimeters.
     * @returns {{ inside: number[][][][], outside: number[][][][] }} Both parts.
     */
    static splitBy(image, stencils, openings = []) {
        const box = GerberAreaGrid.bounds(image)
        const drawing = new GerberAreaDrawing()
        drawing.add(openings, true)
        const edges = drawing.edges()
        for (const stencil of box ? stencils : []) {
            if (!stencil.#root) continue
            const frame = new GerberAreaFrame(
                box.left - MARGIN,
                box.bottom - MARGIN,
                box.right + MARGIN,
                box.top + MARGIN
            )
            GerberAreaStencil.#collect(stencil.#root, frame)
            const isCovered = frame.coversAll()
            if (!frame.isUniform) frame.appendTo(edges, true)
            frame.release()
            if (isCovered) {
                edges.release()
                return { inside: image, outside: [] }
            }
        }
        if (!edges.count) {
            edges.release()
            return { inside: [], outside: image }
        }
        const { units } = GerberAreaGrid
        const subject = new GerberAreaDrawing(edges)
        subject.add(image, false)
        const sweep = new GerberAreaSweep(
            GerberAreaNoder.split(subject.edges())
        )
        edges.release()
        sweep.mark(GerberAreaSweep.SHARED)
        const inside = GerberAreaRings.polygons(sweep, units)
        sweep.mark(GerberAreaSweep.LEFT)
        const outside = GerberAreaRings.polygons(sweep, units)
        sweep.release()
        return { inside, outside }
    }

    /**
     * Lets a frame take the openings near it.
     * @param {Record<string, any>} box Divided or final box.
     * @param {GerberAreaFrame} frame Frame around an image.
     * @returns {void}
     */
    static #collect(box, frame) {
        if (!frame.meets(box)) return
        // A box that is needed as a whole is taken without its cuts.
        if (!box.parts || frame.contains(box)) {
            frame.take(box.border)
            return
        }
        for (const part of box.parts) GerberAreaStencil.#collect(part, frame)
    }

    /**
     * Divides a box until few edges are left in every part.
     * @param {GerberAreaEdges} border Border of the openings in the box.
     * @param {{ left: number, bottom: number, right: number, top: number }} bounds Box.
     * @param {number} depth Number of cuts so far.
     * @returns {Record<string, any>} Box with its border and its parts.
     */
    static #divide(border, bounds, depth) {
        const box = { ...bounds, border, parts: null }
        if (border.count <= SMALL_BOX || depth >= DEEPEST_BOX) return box
        const cut = GerberAreaStencil.#bestCut(border, bounds)
        if (!cut) return box
        const parts = cut.upright
            ? [
                  { ...bounds, right: cut.place },
                  { ...bounds, left: cut.place }
              ]
            : [
                  { ...bounds, top: cut.place },
                  { ...bounds, bottom: cut.place }
              ]
        const borders = parts.map((part) => {
            const frame = new GerberAreaFrame(
                part.left,
                part.bottom,
                part.right,
                part.top
            )
            const reduced = new GerberAreaEdges()
            frame.take(border)
            frame.appendTo(reduced, false)
            frame.release()
            return reduced
        })
        if (borders[0].count + borders[1].count > border.count * WORTHWHILE) {
            return box
        }
        box.parts = parts.map((part, index) =>
            GerberAreaStencil.#divide(borders[index], part, depth + 1)
        )
        return box
    }

    /**
     * Finds a cut near the middle that divides as few edges as possible.
     * @param {GerberAreaEdges} border Border of the openings in a box.
     * @param {{ left: number, bottom: number, right: number, top: number }} bounds Box.
     * @returns {{ upright: boolean, place: number, divided: number } | null} Cut.
     */
    static #bestCut(border, bounds) {
        let best = null
        for (const upright of [true, false]) {
            const starts = upright ? border.ax : border.ay
            const ends = upright ? border.bx : border.by
            const from = upright ? bounds.left : bounds.bottom
            const to = upright ? bounds.right : bounds.top
            const step = Math.max(1, Math.floor(border.count / CUT_SAMPLES))
            const places = []
            for (let edge = 0; edge < border.count; edge += step) {
                places.push(starts[edge])
            }
            places.sort((first, second) => first - second)
            for (const share of CUT_SHARES) {
                const place = places[Math.floor(places.length * share)]
                if (place <= from || place >= to) continue
                let divided = 0
                for (let edge = 0; edge < border.count; edge += 1) {
                    if (starts[edge] < place !== ends[edge] < place) {
                        divided += 1
                    }
                }
                if (!best || divided < best.divided) {
                    best = { upright, place, divided }
                }
            }
        }
        return best
    }

    /**
     * Returns the box around a border.
     * @param {GerberAreaEdges} border Border.
     * @returns {{ left: number, bottom: number, right: number, top: number }} Box.
     */
    static #bounds(border) {
        const bounds = {
            left: Infinity,
            bottom: Infinity,
            right: -Infinity,
            top: -Infinity
        }
        for (let edge = 0; edge < border.count; edge += 1) {
            bounds.left = Math.min(bounds.left, border.ax[edge])
            bounds.right = Math.max(bounds.right, border.bx[edge])
            bounds.bottom = Math.min(
                bounds.bottom,
                border.ay[edge],
                border.by[edge]
            )
            bounds.top = Math.max(bounds.top, border.ay[edge], border.by[edge])
        }
        return bounds
    }
}

Object.freeze(GerberAreaStencil.prototype)
Object.freeze(GerberAreaStencil)
