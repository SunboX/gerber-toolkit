import { GerberAreaDrawing } from './GerberAreaDrawing.mjs'
import { GerberAreaGrid } from './GerberAreaGrid.mjs'
import { GerberAreaNoder } from './GerberAreaNoder.mjs'
import { GerberAreaRings } from './GerberAreaRings.mjs'
import { GerberAreaSweep } from './GerberAreaSweep.mjs'

/**
 * Collects dark and clear exposures in the order of a Gerber file. Dark
 * exposures followed by clear ones are computed in one step, so a drawing only
 * has to be computed again where a dark exposure covers cleared places.
 */
export class GerberAreaCanvas {
    #drawing = new GerberAreaDrawing()
    #hasClear = false

    /**
     * Exposes one image.
     * @param {number[][][][]} image Polygons in millimeters.
     * @param {boolean} clear Whether the image is erased instead of drawn.
     * @returns {void}
     */
    expose(image, clear) {
        if (!this.#prepare(clear)) return
        this.#drawing.add(image, clear)
        this.#hasClear = clear
    }

    /**
     * Exposes one area by its outline.
     * @param {import('./GerberAreaCorners.mjs').GerberAreaCorners} corners Outline in millimeters.
     * @param {boolean} clear Whether the area is erased instead of drawn.
     * @returns {void}
     */
    exposeOutline(corners, clear) {
        if (!this.#prepare(clear)) return
        this.#drawing.addOutline(corners, clear)
        this.#hasClear = clear
    }

    /**
     * Prepares the drawing for the next exposure. A dark one after a clear one
     * needs to know what the clear one has left.
     * @param {boolean} clear Whether the next exposure erases.
     * @returns {boolean} Whether the exposure has an effect. There is nothing to erase on an empty canvas.
     */
    #prepare(clear) {
        if (clear) return !this.#drawing.isEmpty
        if (this.#hasClear) {
            const sweep = this.#develop()
            this.#drawing.edges().release()
            this.#drawing = new GerberAreaDrawing(sweep.outline())
            sweep.release()
        }
        return true
    }

    /**
     * Returns the drawing after all exposures.
     * @returns {number[][][][]} Polygons in millimeters.
     */
    image() {
        const sweep = this.#develop()
        const image = GerberAreaRings.polygons(sweep, GerberAreaGrid.units)
        sweep.release()
        return image
    }

    /**
     * Computes the dark places.
     * @returns {GerberAreaSweep} Area with its border.
     */
    #develop() {
        return new GerberAreaSweep(
            GerberAreaNoder.split(this.#drawing.edges())
        ).mark(GerberAreaSweep.LEFT)
    }
}

Object.freeze(GerberAreaCanvas.prototype)
Object.freeze(GerberAreaCanvas)
