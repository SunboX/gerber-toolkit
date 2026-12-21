import { GerberCircuitJsonShapes } from './GerberCircuitJsonShapes.mjs'

/**
 * Keeps the images of aperture macros during one projection. A macro is
 * flashed many times, and every flash brings its own copy of the same parts.
 */
export class GerberCircuitJsonMacroImages {
    static #known = null

    /**
     * Runs a projection that uses every macro image again. The images are
     * dropped afterwards, because the parts may be changed between projections.
     * @template T
     * @param {() => T} project Projection.
     * @returns {T} Its result.
     */
    static during(project) {
        const outer = GerberCircuitJsonMacroImages.#known
        GerberCircuitJsonMacroImages.#known = outer ?? new Map()
        try {
            return project()
        } finally {
            GerberCircuitJsonMacroImages.#known = outer
        }
    }

    /**
     * Returns the image of a macro. It must not be changed.
     * @param {Record<string, any>[]} parts Macro parts with their final values.
     * @param {(parts: Record<string, any>[]) => number[][][][]} compose Computes the image of unknown parts.
     * @returns {number[][][][]} Image.
     */
    static get(parts, compose) {
        const known = GerberCircuitJsonMacroImages.#known
        if (!known) return compose(parts)
        const key = GerberCircuitJsonMacroImages.#key(parts)
        const alike = known.get(key) ?? []
        const same = alike.find((entry) =>
            GerberCircuitJsonShapes.areSame(entry.parts, parts)
        )
        if (same) return same.image
        const image = compose(parts)
        known.set(key, [...alike, { image, parts }])
        return image
    }

    /**
     * Returns a short key that equal parts have in common.
     * @param {Record<string, any>[]} parts Macro parts.
     * @returns {string} Key.
     */
    static #key(parts) {
        const sizes = parts.map(
            (part) => part?.diameter ?? part?.width ?? part?.points?.length
        )
        return `${parts.length}:${sizes.join()}`
    }
}

Object.freeze(GerberCircuitJsonMacroImages.prototype)
Object.freeze(GerberCircuitJsonMacroImages)
