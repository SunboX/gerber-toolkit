import { GerberCircuitJsonCopperImageProjector } from './GerberCircuitJsonCopperImageProjector.mjs'
import { GerberCircuitJsonShapes } from './GerberCircuitJsonShapes.mjs'

/**
 * Composes the images of the layers of one document. Archives often hold the
 * same fabrication data more than once, for example for one board and for its
 * panel, so layers with the same shapes share one image.
 */
export class GerberCircuitJsonLayerImages {
    #alike = new Map()
    #known = []

    /** @param {Record<string, any>[]} layers Native layers. */
    constructor(layers) {
        for (const layer of layers) {
            const key = GerberCircuitJsonLayerImages.#key(layer)
            this.#alike.set(key, (this.#alike.get(key) ?? 0) + 1)
        }
    }

    /**
     * Returns the image of a layer. It must not be changed.
     * @param {Record<string, any>} layer Native layer.
     * @param {import('./GerberCircuitJsonLayerReport.mjs').GerberCircuitJsonLayerReport} report Report of the layer.
     * @param {boolean} [isNeededAgain] Whether the image of this layer is asked for once more.
     * @returns {number[][][][]} Composed image.
     */
    get(layer, report, isNeededAgain = false) {
        const primitives = GerberCircuitJsonLayerImages.#primitives(layer)
        const key = GerberCircuitJsonLayerImages.#key(layer)
        const hasAlike = this.#alike.get(key) > 1
        const known = this.#known.find(
            (entry) =>
                entry.primitives === primitives ||
                (hasAlike &&
                    entry.isComplete &&
                    entry.key === key &&
                    GerberCircuitJsonShapes.areSame(
                        entry.primitives,
                        primitives
                    ))
        )
        if (known) return known.image
        const before = report.missingAreas
        const image = GerberCircuitJsonCopperImageProjector.compose(
            primitives,
            report
        )
        // Every layer reports its own missing areas, so it has to find them.
        const isComplete = report.missingAreas === before
        if (isNeededAgain || (hasAlike && isComplete)) {
            this.#known.push({ image, isComplete, key, primitives })
        }
        return image
    }

    /** @param {Record<string, any>} layer Native layer. @returns {Record<string, any>[]} Its primitives. */
    static #primitives(layer) {
        return Array.isArray(layer?.primitives) ? layer.primitives : []
    }

    /**
     * Returns a short key that layers with the same shapes have in common.
     * @param {Record<string, any>} layer Native layer.
     * @returns {string} Key.
     */
    static #key(layer) {
        const primitives = GerberCircuitJsonLayerImages.#primitives(layer)
        const middle = primitives[primitives.length >> 1]
        return [
            primitives.length,
            middle?.type,
            middle?.x ?? middle?.x1 ?? middle?.points?.[0]?.x,
            middle?.y ?? middle?.y1 ?? middle?.points?.[0]?.y
        ].join()
    }
}

Object.freeze(GerberCircuitJsonLayerImages.prototype)
Object.freeze(GerberCircuitJsonLayerImages)
