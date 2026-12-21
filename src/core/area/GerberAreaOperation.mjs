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
        return GerberAreaOperation.#combine(
            images,
            [],
            GerberAreaOperation.#isCovered
        )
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
            GerberAreaOperation.#isLeft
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
            GerberAreaOperation.#isShared
        )
    }

    /** @param {number} subject Subject winding. @returns {boolean} Whether the subject covers the place. */
    static #isCovered(subject) {
        return subject > 0
    }

    /** @param {number} subject Subject winding. @param {number} clip Clip winding. @returns {boolean} Whether only the subject covers the place. */
    static #isLeft(subject, clip) {
        return subject > 0 && clip <= 0
    }

    /** @param {number} subject Subject winding. @param {number} clip Clip winding. @returns {boolean} Whether both cover the place. */
    static #isShared(subject, clip) {
        return subject > 0 && clip > 0
    }

    /**
     * Computes one area from subject and clip images.
     * @param {number[][][][][]} subjects Subject images.
     * @param {number[][][][][]} clips Clip images.
     * @param {(subject: number, clip: number) => boolean} holds Area rule.
     * @returns {number[][][][]} Image of the area.
     */
    static #combine(subjects, clips, holds) {
        const drawing = new GerberAreaDrawing()
        for (const image of subjects) drawing.add(image, false)
        for (const image of clips) drawing.add(image, true)
        return GerberAreaRings.polygons(
            new GerberAreaSweep(GerberAreaNoder.split(drawing.edges())).mark(
                holds
            ),
            GerberAreaGrid.units
        )
    }
}

Object.freeze(GerberAreaOperation.prototype)
Object.freeze(GerberAreaOperation)
