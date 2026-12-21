import { GerberAreaDrawing } from './GerberAreaDrawing.mjs'
import { GerberAreaGrid } from './GerberAreaGrid.mjs'
import { GerberAreaNoder } from './GerberAreaNoder.mjs'
import { GerberAreaRings } from './GerberAreaRings.mjs'
import { GerberAreaSweep } from './GerberAreaSweep.mjs'

/**
 * Joins, cuts, and intersects images: lists of polygons in millimeters, each a
 * list of closed rings with the outline first and its holes after it.
 */
export class GerberAreaOperation {
    /**
     * Joins images.
     * @param {number[][][][][]} images Images.
     * @returns {number[][][][]} Everything any image covers.
     */
    static union(images) {
        return GerberAreaOperation.#combine(images, [], GerberAreaSweep.COVERED)
    }

    /**
     * Cuts an image out of another.
     * @param {number[][][][]} image Image.
     * @param {number[][][][]} cut Image to remove.
     * @returns {number[][][][]} What is left of the image.
     */
    static difference(image, cut) {
        return GerberAreaOperation.#combine(
            [image],
            [cut],
            GerberAreaSweep.LEFT
        )
    }

    /**
     * Intersects two images.
     * @param {number[][][][]} image Image.
     * @param {number[][][][]} other Other image.
     * @returns {number[][][][]} What both images cover.
     */
    static intersection(image, other) {
        return GerberAreaOperation.#combine(
            [image],
            [other],
            GerberAreaSweep.SHARED
        )
    }

    /**
     * Computes one area from subject and clip images.
     * @param {number[][][][][]} subjects Subject images.
     * @param {number[][][][][]} clips Clip images.
     * @param {number} rule Rule of the area.
     * @returns {number[][][][]} Image of the area.
     */
    static #combine(subjects, clips, rule) {
        const drawing = new GerberAreaDrawing()
        for (const image of subjects) drawing.add(image, false)
        for (const image of clips) drawing.add(image, true)
        const edges = drawing.edges()
        const sweep = new GerberAreaSweep(GerberAreaNoder.split(edges))
        edges.release()
        const image = GerberAreaRings.polygons(
            sweep.mark(rule),
            GerberAreaGrid.units
        )
        sweep.release()
        return image
    }
}

Object.freeze(GerberAreaOperation.prototype)
Object.freeze(GerberAreaOperation)
