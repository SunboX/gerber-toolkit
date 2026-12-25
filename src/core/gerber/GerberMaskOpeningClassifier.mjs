import { GerberCircuitJsonCopperImageProjector } from '../../convergence/GerberCircuitJsonCopperImageProjector.mjs'
import { GerberCircuitJsonMacroImages } from '../../convergence/GerberCircuitJsonMacroImages.mjs'
import { GerberAreaOperation } from '../area/GerberAreaOperation.mjs'
import { GerberBlockShapes } from './GerberBlockShapes.mjs'
import { GerberBoundsIndex } from './GerberBoundsIndex.mjs'

/**
 * Width in millimeters up to which the edge of bare copper may lie below the
 * mask. Files round their numbers, and round shapes have straight sides.
 */
const TOLERANCE = 0.0127
/** Distance in millimeters that rounded numbers may differ by. */
const NOISE = 1e-6

const SIDES = { top: ['top'], bottom: ['bottom'], both: ['top', 'bottom'] }

/**
 * Tells which copper the solder mask leaves bare. Mask files draw the openings,
 * so copper is compared with the exact shapes of the same side.
 */
export class GerberMaskOpeningClassifier {
    /** @type {Map<string, GerberBoundsIndex>} Openings by side. */
    #openings = new Map()
    /** @type {Map<string, WeakSet<object>>} Bare shapes by side. */
    #bare = new Map()

    /**
     * Compares copper with the solder mask.
     * @param {object[]} layers Source fabrication layers.
     * @param {object[]} [drawnLayers] Layers whose copper is compared.
     * @returns {GerberMaskOpeningClassifier}
     */
    static build(layers, drawnLayers = layers) {
        const mask = new GerberMaskOpeningClassifier()
        GerberCircuitJsonMacroImages.during(() => {
            mask.#readOpenings(layers || [])
            for (const layer of drawnLayers || []) mask.#compareLayer(layer)
        })
        return mask
    }

    /**
     * Checks whether a side has a mask file. A file without a single opening
     * covers its whole side.
     * @param {'top' | 'bottom' | 'both'} side Board side.
     * @returns {boolean}
     */
    hasMask(side) {
        return SIDES[side].some((name) => this.#openings.has(name))
    }

    /**
     * Checks whether the mask leaves a shape bare.
     * @param {object} primitive Shape of a compared layer, or a part of a block.
     * @param {'top' | 'bottom' | 'both'} side Board side.
     * @param {number[][][][] | null} [rest] Polygons in millimeters that are left of the shape, or null for a whole one.
     * @returns {boolean}
     */
    isBare(primitive, side, rest = null) {
        return SIDES[side].some((name) =>
            rest
                ? this.hasMask(name) && this.#leavesBare(primitive, rest, name)
                : this.#bare.get(name)?.has(primitive)
        )
    }

    /**
     * Checks whether the mask is open over a round hole.
     * @param {{ x: number, y: number, diameter: number }} hole Hole in millimeters.
     * @param {'top' | 'bottom'} side Board side.
     * @returns {boolean}
     */
    isOpenOver({ x, y, diameter }, side) {
        const circle = { type: 'flash', shape: 'circle', x, y, diameter }
        return (
            this.hasMask(side) &&
            this.#leavesBare(
                circle,
                GerberMaskOpeningClassifier.#image(circle),
                side
            )
        )
    }

    /**
     * Collects the openings of all mask files.
     * @param {object[]} layers Source fabrication layers.
     * @returns {void}
     */
    #readOpenings(layers) {
        const openings = new Map()
        for (const layer of layers) {
            if (!String(layer?.role || '').includes('soldermask')) continue
            const found = GerberMaskOpeningClassifier.#layerOpenings(
                layer.primitives || []
            )
            for (const side of GerberMaskOpeningClassifier.#sides(layer)) {
                openings.set(side, (openings.get(side) || []).concat(found))
            }
        }
        for (const [side, found] of openings) {
            this.#openings.set(side, new GerberBoundsIndex(found))
            this.#bare.set(side, new WeakSet())
        }
    }

    /**
     * Compares the shapes of one copper layer with the mask of its side.
     * @param {object} layer Source layer.
     * @returns {void}
     */
    #compareLayer(layer) {
        if (!/(?:^|-)?copper$/u.test(String(layer?.role || ''))) return
        const sides = GerberMaskOpeningClassifier.#sides(layer).filter((side) =>
            this.#openings.has(side)
        )
        if (!sides.length) return

        for (const { shape, placed } of GerberMaskOpeningClassifier.#shapes(
            layer.primitives
        )) {
            const image = GerberMaskOpeningClassifier.#image(placed)
            for (const side of sides) {
                if (this.#leavesBare(shape, image, side)) {
                    this.#bare.get(side).add(shape)
                }
            }
        }
    }

    /**
     * Checks whether the mask of a side leaves an image bare. A pad counts as
     * bare when most of it is, because the mask often covers its edge. A track
     * or an area has to lie in openings completely.
     * @param {object} shape Shape that the image shows.
     * @param {number[][][][]} image Image of the shape.
     * @param {string} side Board side with a mask.
     * @returns {boolean}
     */
    #leavesBare(shape, image, side) {
        if (!image.length) return false
        const bounds = GerberMaskOpeningClassifier.#bounds(image)
        const near = this.#openings.get(side).near(bounds)
        if (!near.length) return false
        if (
            near.some((opening) =>
                GerberMaskOpeningClassifier.#encloses(opening, image, bounds)
            )
        ) {
            return true
        }

        const isPad = shape.type === 'flash'
        if (!isPad && GerberMaskOpeningClassifier.#leaves(image, near)) {
            return false
        }
        try {
            const covered = GerberAreaOperation.difference(
                image,
                near.map((opening) => opening.polygon)
            )
            return isPad
                ? GerberMaskOpeningClassifier.#measure(covered).area <
                      GerberMaskOpeningClassifier.#measure(image).area / 2
                : covered.every((polygon) => {
                      const { area, length } =
                          GerberMaskOpeningClassifier.#measure([polygon])
                      return 2 * area <= TOLERANCE * length
                  })
        } catch {
            return false
        }
    }

    /**
     * Checks whether an image lies in one opening for sure. Most pads do, so
     * this saves the exact comparison. A corner on the inner side of all edges
     * is inside of a ring of any form, and so is everything between such
     * corners.
     * @param {{ polygon: number[][][], minX: number, minY: number, maxX: number, maxY: number }} opening Opening with its bounds.
     * @param {number[][][][]} image Image.
     * @param {{ minX: number, minY: number, maxX: number, maxY: number }} bounds Bounds of the image.
     * @returns {boolean} False also where only the exact comparison can tell.
     */
    static #encloses(opening, image, bounds) {
        const [ring, ...holes] = opening.polygon
        const way = Math.sign(GerberMaskOpeningClassifier.#doubledArea(ring))
        if (
            holes.length ||
            !way ||
            bounds.minX < opening.minX - NOISE ||
            bounds.minY < opening.minY - NOISE ||
            bounds.maxX > opening.maxX + NOISE ||
            bounds.maxY > opening.maxY + NOISE
        ) {
            return false
        }

        for (let index = 1; index < ring.length; index += 1) {
            const [x, y] = ring[index - 1]
            const width = way * (ring[index][0] - x)
            const height = way * (ring[index][1] - y)
            const least = -NOISE * (Math.abs(width) + Math.abs(height))
            for (const [outline] of image) {
                for (const corner of outline) {
                    if (
                        width * (corner[1] - y) - height * (corner[0] - x) <
                        least
                    ) {
                        return false
                    }
                }
            }
        }
        return true
    }

    /**
     * Checks whether a corner of an image lies beside all openings. Most tracks
     * and areas only touch some openings, so this saves the exact comparison.
     * @param {number[][][][]} image Image.
     * @param {{ minX: number, minY: number, maxX: number, maxY: number }[]} openings Openings with their bounds.
     * @returns {boolean}
     */
    static #leaves(image, openings) {
        return image.some(([outline]) =>
            outline.some(([x, y]) =>
                openings.every(
                    ({ minX, minY, maxX, maxY }) =>
                        x < minX - TOLERANCE ||
                        x > maxX + TOLERANCE ||
                        y < minY - TOLERANCE ||
                        y > maxY + TOLERANCE
                )
            )
        )
    }

    /**
     * Returns the openings that a mask layer draws.
     * @param {object[]} primitives Shapes of the layer.
     * @returns {{ polygon: number[][][], minX: number, minY: number, maxX: number, maxY: number }[]} Openings with their bounds.
     */
    static #layerOpenings(primitives) {
        const projector = GerberCircuitJsonCopperImageProjector
        const polygons = projector.requiresComposition(primitives)
            ? projector.compose(primitives, {
                  area: GerberMaskOpeningClassifier.#computed
              })
            : primitives.flatMap(GerberMaskOpeningClassifier.#image)
        return polygons.map((polygon) => ({
            polygon,
            ...GerberMaskOpeningClassifier.#bounds([polygon])
        }))
    }

    /**
     * Lists the shapes of a layer. The parts of a block are shapes of their own
     * and lie where their block puts them.
     * @param {object[] | undefined} primitives Source primitives.
     * @returns {Iterable<{ shape: object, placed: object }>}
     */
    static *#shapes(primitives) {
        for (const shape of primitives || []) {
            if (shape?.shape === 'block') yield* GerberBlockShapes.of(shape)
            else if (shape) yield { shape, placed: shape }
        }
    }

    /**
     * Returns the image of a shape.
     * @param {object} primitive Source primitive.
     * @returns {number[][][][]} Polygons, or none for a damaged shape.
     */
    static #image(primitive) {
        return GerberMaskOpeningClassifier.#computed(() =>
            GerberCircuitJsonCopperImageProjector.primitiveGeometry(primitive)
        )
    }

    /**
     * Runs a computation. Shapes with damaged numbers are left out.
     * @param {() => number[][][][]} compute Computation.
     * @returns {number[][][][]}
     */
    static #computed(compute) {
        try {
            return compute()
        } catch {
            return []
        }
    }

    /**
     * Returns the bounds of an image.
     * @param {number[][][][]} image Image.
     * @returns {{ minX: number, minY: number, maxX: number, maxY: number }}
     */
    static #bounds(image) {
        const bounds = {
            minX: Infinity,
            minY: Infinity,
            maxX: -Infinity,
            maxY: -Infinity
        }
        for (const [outline] of image) {
            for (const [x, y] of outline) {
                if (x < bounds.minX) bounds.minX = x
                if (y < bounds.minY) bounds.minY = y
                if (x > bounds.maxX) bounds.maxX = x
                if (y > bounds.maxY) bounds.maxY = y
            }
        }
        return bounds
    }

    /**
     * Measures an image.
     * @param {number[][][][]} image Image.
     * @returns {{ area: number, length: number }} Area and length of all edges.
     */
    static #measure(image) {
        let area = 0
        let length = 0
        for (const polygon of image) {
            polygon.forEach((ring, index) => {
                for (let corner = 1; corner < ring.length; corner += 1) {
                    const [x1, y1] = ring[corner - 1]
                    const [x2, y2] = ring[corner]
                    length += Math.hypot(x2 - x1, y2 - y1)
                }
                // The first ring is the outline, the others are holes.
                const doubled = GerberMaskOpeningClassifier.#doubledArea(ring)
                area += ((index ? -1 : 1) * Math.abs(doubled)) / 2
            })
        }
        return { area, length }
    }

    /**
     * Returns twice the area of a ring, negative for a clockwise one.
     * @param {number[][]} ring Closed ring.
     * @returns {number}
     */
    static #doubledArea(ring) {
        let doubled = 0
        for (let corner = 1; corner < ring.length; corner += 1) {
            const [x1, y1] = ring[corner - 1]
            const [x2, y2] = ring[corner]
            doubled += x1 * y2 - x2 * y1
        }
        return doubled
    }

    /**
     * Resolves the board sides of a layer.
     * @param {object} layer Source layer.
     * @returns {string[]}
     */
    static #sides(layer) {
        const role = String(layer?.role || '')
        const [side] = [layer?.side, role.split('-')[0]].filter(
            (name) => name === 'top' || name === 'bottom'
        )
        return SIDES[side || 'both']
    }
}
