import { GerberBounds } from '../core/gerber/GerberBounds.mjs'
import { GerberPrimitiveBuilder } from '../core/gerber/GerberPrimitiveBuilder.mjs'

const VIEW_BOX_PADDING = 4

/**
 * Resolves SVG viewBox bounds for rendered Gerber layers.
 */
export class GerberPcbSvgBounds {
    /**
     * Resolves normalized SVG bounds.
     * @param {object} documentModel Normalized Gerber document.
     * @param {object[]} layers Layers selected for rendering.
     * @returns {{ minX: number, minY: number, width: number, height: number }}
     */
    static resolve(documentModel, layers) {
        const layerBounds = GerberPcbSvgBounds.#layerBounds(layers)
        if (layerBounds) {
            return GerberPcbSvgBounds.#normalizeBounds(layerBounds)
        }

        const bounds = documentModel?.pcb?.bounds || {}
        return GerberPcbSvgBounds.#normalizeBounds(bounds)
    }

    /**
     * Normalizes arbitrary bounds into SVG viewBox dimensions.
     * @param {object} bounds Bounds candidate.
     * @returns {{ minX: number, minY: number, width: number, height: number }}
     */
    static #normalizeBounds(bounds) {
        const minX = Number(bounds.minX || 0)
        const minY = Number(bounds.minY || 0)
        const maxX = Number(bounds.maxX || minX + 1)
        const maxY = Number(bounds.maxY || minY + 1)
        const width = Math.max(1, GerberPcbSvgBounds.#round(maxX - minX))
        const height = Math.max(1, GerberPcbSvgBounds.#round(maxY - minY))
        return {
            minX: GerberPcbSvgBounds.#round(minX - VIEW_BOX_PADDING),
            minY: GerberPcbSvgBounds.#round(minY - VIEW_BOX_PADDING),
            width: GerberPcbSvgBounds.#round(width + VIEW_BOX_PADDING * 2),
            height: GerberPcbSvgBounds.#round(height + VIEW_BOX_PADDING * 2)
        }
    }

    /**
     * Resolves bounds for the layers currently visible in the SVG.
     * @param {object[]} layers Rendered layers.
     * @returns {GerberBounds | null}
     */
    static #layerBounds(layers) {
        const bounds = new GerberBounds()
        for (const layer of Array.isArray(layers) ? layers : []) {
            for (const primitive of layer.primitives || []) {
                GerberPrimitiveBuilder.includeBounds(bounds, primitive)
            }
            for (const drill of layer.drills || []) {
                // A round hole has one point, and a slot has two ends.
                const { x, y, x1 = x, y1 = y, x2 = x, y2 = y } = drill
                const radius = Math.max(Number(drill.diameter || 0), 0) / 2
                bounds.includeSegment(x1, y1, x2, y2, radius)
            }
        }
        return Number.isFinite(bounds.minX) ? bounds : null
    }

    /**
     * Rounds a numeric value for stable SVG coordinates.
     * @param {number} value Number.
     * @returns {number}
     */
    static #round(value) {
        return Number(Number(value || 0).toFixed(6))
    }
}
