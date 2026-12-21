import { GerberAreaOperation } from '../core/area/GerberAreaOperation.mjs'
import { GerberAreaStencil } from '../core/area/GerberAreaStencil.mjs'

/** Interprets an X2 file image inside the finite physical board domain. */
export class GerberCircuitJsonPhysicalImage {
    /**
     * Resolves the board area. A profile that cannot be computed is reported
     * and replaced by the bounds of all layers.
     * @param {Record<string, any>} profile Projected board profile.
     * @param {Record<string, any>} document Native Gerber document.
     * @param {import('./GerberCircuitJsonLayerReport.mjs').GerberCircuitJsonLayerReport} report Report of the profile layer.
     * @returns {{ image: number[][][][], stencil: GerberAreaStencil, fallback: boolean }} Finite domain.
     */
    static domain(profile, document, report) {
        const [domain] = report.area(() => [
            GerberCircuitJsonPhysicalImage.#boardDomain(profile, document)
        ])
        return (
            domain ?? GerberCircuitJsonPhysicalImage.#boardDomain({}, document)
        )
    }

    /**
     * Builds the union of board outlines minus every owned cutout.
     * @param {Record<string, any>} profile Projected board profile.
     * @param {Record<string, any>} document Native Gerber document.
     * @returns {{ image: number[][][][], stencil: GerberAreaStencil, fallback: boolean }} Finite domain.
     */
    static #boardDomain(profile, document) {
        const boards = (profile?.boards || [])
            .map((board) =>
                GerberCircuitJsonPhysicalImage.#polygon(board.outline)
            )
            .filter((image) => image.length)
        let image = GerberAreaOperation.union(boards)
        const fallback = !image.length
        if (fallback) {
            image = GerberCircuitJsonPhysicalImage.#boundsDomain(
                document?.pcb?.bounds
            )
        }
        const cutouts = (profile?.cutouts || [])
            .map((cutout) =>
                GerberCircuitJsonPhysicalImage.#polygon(cutout.points)
            )
            .filter((cutout) => cutout.length)
        if (image.length && cutouts.length) {
            image = GerberAreaOperation.difference(
                image,
                GerberAreaOperation.union(cutouts)
            )
        }
        return { image, stencil: new GerberAreaStencil(image), fallback }
    }

    /**
     * Reads explicit X2 material polarity without changing LP composition.
     * @param {Record<string, any>} layer Native layer.
     * @returns {'negative' | 'positive' | null} Explicit material polarity.
     */
    static filePolarity(layer) {
        const value = layer?.attributes?.file?.FilePolarity
        const token = String(Array.isArray(value) ? value[0] : value || '')
            .trim()
            .toLowerCase()
        if (token === 'negative') return 'negative'
        if (token === 'positive') return 'positive'
        return null
    }

    /**
     * Resolves the generated image, including deprecated IPNEG reversal.
     * @param {number[][][][]} image Composed file image.
     * @param {{ image: number[][][][] }} domain Finite board domain.
     * @param {'negative' | 'positive' | undefined} imagePolarity Legacy image polarity.
     * @returns {number[][][][]} Generated image.
     */
    static generatedImage(image, domain, imagePolarity) {
        return imagePolarity === 'negative' && domain.image.length
            ? GerberAreaOperation.difference(domain.image, image)
            : image
    }

    /**
     * Resolves the physical material of a layer from its generated image.
     * @param {number[][][][]} image Generated image.
     * @param {{ image: number[][][][], stencil: GerberAreaStencil }} domain Finite board domain.
     * @param {'negative' | 'positive'} filePolarity X2 material polarity.
     * @returns {{ material: number[][][][], isWithin: boolean }} Material on the board and whether nothing of the image lies beside it.
     */
    static material(image, domain, filePolarity) {
        const isNegative = filePolarity === 'negative'
        if (!domain.image.length) {
            return { material: isNegative ? [] : image, isWithin: true }
        }
        if (isNegative) {
            return {
                material: GerberAreaOperation.difference(domain.image, image),
                isWithin: true
            }
        }
        const { inside, outside } = domain.stencil.split(image)
        return { material: inside, isWithin: !outside.length }
    }

    /**
     * Tells whether nothing of an image lies beside the board.
     * @param {number[][][][]} image Image.
     * @param {{ image: number[][][][], stencil: GerberAreaStencil }} domain Finite board domain.
     * @returns {boolean} Whether clipping would leave it as it is.
     */
    static isWithin(image, domain) {
        return (
            !domain.image.length || !domain.stencil.split(image).outside.length
        )
    }

    /**
     * Resolves solder-mask openings from a generated image.
     * @param {number[][][][]} image Generated image.
     * @param {{ image: number[][][][], stencil: GerberAreaStencil }} domain Finite board domain.
     * @param {'negative' | 'positive' | null} filePolarity X2 material polarity.
     * @returns {number[][][][]} Physical mask openings.
     */
    static maskOpenings(image, domain, filePolarity) {
        if (!filePolarity) return image
        const isNegative = filePolarity === 'negative'
        if (!domain.image.length) return isNegative ? image : []
        return isNegative
            ? domain.stencil.split(image).inside
            : GerberAreaOperation.difference(domain.image, image)
    }

    /**
     * Builds one MultiPolygon from a point ring.
     * @param {unknown} points Point sequence.
     * @returns {number[][][][]} MultiPolygon.
     */
    static #polygon(points) {
        if (!Array.isArray(points)) return []
        const ring = points
            .map((point) => [Number(point?.x), Number(point?.y)])
            .filter(([x, y]) => Number.isFinite(x) && Number.isFinite(y))
        if (ring.length < 3) return []
        if (ring[0][0] !== ring.at(-1)[0] || ring[0][1] !== ring.at(-1)[1]) {
            ring.push([...ring[0]])
        }
        return [[ring]]
    }

    /**
     * Builds a rectangle domain from finite native aggregate bounds.
     * @param {Record<string, any>} bounds Native bounds.
     * @returns {number[][][][]} Rectangle image.
     */
    static #boundsDomain(bounds = {}) {
        const minX = Number(bounds.minX)
        const minY = Number(bounds.minY)
        const maxX = Number(bounds.maxX)
        const maxY = Number(bounds.maxY)
        if (![minX, minY, maxX, maxY].every(Number.isFinite)) return []
        const right = maxX > minX ? maxX : minX + 0.000001
        const top = maxY > minY ? maxY : minY + 0.000001
        return [
            [
                [
                    [minX, minY],
                    [right, minY],
                    [right, top],
                    [minX, top],
                    [minX, minY]
                ]
            ]
        ]
    }
}

Object.freeze(GerberCircuitJsonPhysicalImage.prototype)
Object.freeze(GerberCircuitJsonPhysicalImage)
