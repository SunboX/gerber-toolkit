/**
 * Keeps a failed computation inside its layer. One area that cannot be
 * computed is left out, a layer that fails as a whole stays empty, and both
 * become a warning that names the file.
 */
export class GerberCircuitJsonLayerReport {
    #source
    #missingAreas = 0
    #areaReason = ''
    #layerReason = null

    /** @param {Record<string, any>} layer Native layer. */
    constructor(layer) {
        this.#source = String(layer?.fileName || '')
    }

    /** @returns {number} Number of areas that could not be computed so far. */
    get missingAreas() {
        return this.#missingAreas
    }

    /**
     * Computes one area of the layer.
     * @template T
     * @param {() => T[]} compute Computation.
     * @returns {T[]} Result, or an empty list when it failed.
     */
    area(compute) {
        try {
            return compute()
        } catch (error) {
            this.#missingAreas += 1
            this.#areaReason ||= GerberCircuitJsonLayerReport.#reason(error)
            return []
        }
    }

    /**
     * Computes the layer as a whole. After a failure the layer stays empty, so
     * nothing of it is computed any more.
     * @template T
     * @param {() => T} compute Computation.
     * @returns {T | null} Result, or null when the layer failed.
     */
    layer(compute) {
        if (this.#layerReason !== null) return null
        try {
            return compute()
        } catch (error) {
            this.#layerReason = GerberCircuitJsonLayerReport.#reason(error)
            return null
        }
    }

    /**
     * Describes everything that is missing.
     * @returns {Record<string, any>[]} Diagnostic rows.
     */
    diagnostics() {
        const name = this.#source || 'this layer'
        if (this.#layerReason !== null) {
            return [
                this.#warning(
                    'GERBER_LAYER_NOT_COMPUTED',
                    `The areas of ${name} could not be computed and are missing`,
                    this.#layerReason
                )
            ]
        }
        if (!this.#missingAreas) return []
        const missing =
            this.#missingAreas === 1
                ? `One area of ${name} could not be computed and is missing`
                : `${this.#missingAreas} areas of ${name} could not be computed and are missing`
        return [
            {
                ...this.#warning(
                    'GERBER_AREA_NOT_COMPUTED',
                    missing,
                    this.#areaReason
                ),
                details: { missingAreaCount: this.#missingAreas }
            }
        ]
    }

    /**
     * Creates one diagnostic. It is no error, because the file was read and its
     * native layer is complete.
     * @param {string} code Diagnostic code.
     * @param {string} missing What is missing.
     * @param {string} reason Why it could not be computed.
     * @returns {Record<string, any>} Diagnostic row.
     */
    #warning(code, missing, reason) {
        return {
            code,
            severity: 'warning',
            message: `${missing} in the CircuitJSON model. ${reason}`,
            source: this.#source
        }
    }

    /** @param {unknown} error Failure. @returns {string} Its message. */
    static #reason(error) {
        return String(error?.message || error || 'Unknown reason.')
    }
}

Object.freeze(GerberCircuitJsonLayerReport.prototype)
Object.freeze(GerberCircuitJsonLayerReport)
