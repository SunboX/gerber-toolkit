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
        // There is nothing to erase on an empty canvas.
        if (clear && this.#drawing.isEmpty) return
        if (!clear && this.#hasClear) {
            this.#drawing = new GerberAreaDrawing(this.#develop().outline())
            this.#hasClear = false
        }
        this.#drawing.add(image, clear)
        if (clear) this.#hasClear = true
    }

    /**
     * Returns the drawing after all exposures.
     * @returns {number[][][][]} Polygons in millimeters.
     */
    image() {
        return GerberAreaRings.polygons(this.#develop(), GerberAreaGrid.units)
    }

    /**
     * Computes the dark places.
     * @returns {GerberAreaSweep} Area with its border.
     */
    #develop() {
        return new GerberAreaSweep(
            GerberAreaNoder.split(this.#drawing.edges())
        ).mark((dark, clear) => dark > 0 && clear <= 0)
    }
}

Object.freeze(GerberAreaCanvas.prototype)
Object.freeze(GerberAreaCanvas)
