import { GerberCircuitJsonLayerSemantics } from '../convergence/GerberCircuitJsonLayerSemantics.mjs'
import { GerberCopperObjects } from '../core/gerber/GerberCopperObjects.mjs'
import { GerberMaskOpeningClassifier } from '../core/gerber/GerberMaskOpeningClassifier.mjs'

/** @typedef {import('../core/gerber/GerberDrillIndex.mjs').GerberDrillIndex} GerberDrillIndex */

const ROLE_ORDER = [
    'board-outline',
    'nonplated-drill',
    'plated-drill',
    'bottom-copper',
    'bottom-soldermask',
    'bottom-paste',
    'top-copper',
    'top-soldermask',
    'top-paste',
    'bottom-silkscreen',
    'top-silkscreen',
    'fabrication-layer',
    'drill-map'
]
/** Classes of the shapes of copper layers by the kind of their object. */
const COPPER_CLASSES = {
    tracks: ' pcb-track',
    zones: ' pcb-region',
    vias: ' pcb-via',
    pads: ' pcb-pad'
}
/** Drawings of files that belong to no layer of the board. */
const DOCUMENTATION = {
    key: 'fabrication',
    layerClass: ' pcb-fabrication'
}
/** Kinds of objects that fill a layer of their own, by the end of its role. */
const LAYER_OBJECTS = [
    { role: 'board-outline', key: 'page' },
    {
        role: 'silkscreen',
        key: 'silkscreen',
        layerClass: ' pcb-silkscreen',
        shapeClass: ' pcb-drawing pcb-drawing--silk'
    },
    {
        role: 'soldermask',
        key: 'solder-mask',
        layerClass: ' pcb-solder-mask'
    },
    { role: 'paste', key: 'solder-paste', layerClass: ' pcb-solder-paste' },
    {
        role: 'drill',
        key: 'holes',
        shapeClass: ' pcb-via-drill pcb-pad-drill'
    }
]

/**
 * Resolves Gerber source layers into active-side PCB view semantics.
 */
export class GerberPcbLayerViewModel {
    /**
     * Normalizes caller-provided board side values.
     * @param {unknown} side Requested side.
     * @returns {'top' | 'bottom'}
     */
    static normalizeSide(side) {
        return side === 'bottom' ? 'bottom' : 'top'
    }

    /**
     * Checks whether a layer belongs in composite PCB view.
     * @param {object} layer Source layer.
     * @param {'top' | 'bottom'} side Active board side.
     * @returns {boolean}
     */
    static isCompositeLayerVisible(layer, side) {
        if (!layer || layer.isDocumentation) return false
        if (GerberPcbLayerViewModel.isBoardOutlineLayer(layer)) return true
        if (GerberPcbLayerViewModel.isDrillLayer(layer)) return true
        if (GerberPcbLayerViewModel.isCopperLayer(layer)) return true
        if (GerberPcbLayerViewModel.isSilkscreenLayer(layer)) {
            return GerberPcbLayerViewModel.isSurfaceLayer(layer, side)
        }

        return false
    }

    /**
     * Resolves one source layer's render order.
     * @param {object} layer Source layer.
     * @param {'top' | 'bottom'} side Active board side.
     * @returns {number}
     */
    static roleOrder(layer, side) {
        if (GerberPcbLayerViewModel.isBoardOutlineLayer(layer)) return 0
        if (GerberPcbLayerViewModel.isCopperLayer(layer)) {
            return GerberPcbLayerViewModel.isSurfaceLayer(layer, side) ? 30 : 10
        }
        if (GerberPcbLayerViewModel.isSilkscreenLayer(layer)) return 40
        if (GerberPcbLayerViewModel.isDrillLayer(layer)) return 50

        const index = ROLE_ORDER.indexOf(layer?.role)
        return index === -1 ? ROLE_ORDER.length : index
    }

    /**
     * Builds app palette classes for one layer.
     * @param {object} layer Source layer.
     * @param {'top' | 'bottom'} side Active board side.
     * @param {{ renderMode?: string }} [options] Layer render context.
     * @returns {string}
     */
    static layerAppClasses(layer, side, options = {}) {
        if (!GerberPcbLayerViewModel.isCopperLayer(layer)) {
            return GerberPcbLayerViewModel.#layerObject(layer)?.layerClass || ''
        }
        const isSurface =
            options.renderMode === 'separated' ||
            GerberPcbLayerViewModel.isSurfaceLayer(layer, side)

        return (
            ' pcb-copper ' +
            (isSurface ? 'pcb-copper--surface' : 'pcb-copper--subsurface')
        )
    }

    /**
     * Builds render-time lookup data from the selected fabrication layers.
     * @param {object[]} layers Source layers selected for rendering.
     * @param {object[]} [sourceLayers] All source fabrication layers.
     * @returns {{ viaHoles: GerberDrillIndex, solderMask: GerberMaskOpeningClassifier }}
     */
    static renderContext(layers, sourceLayers = layers) {
        const drawnLayers = Array.isArray(layers) ? layers : []
        return {
            viaHoles: GerberCopperObjects.viaHoles(
                drawnLayers
                    .filter(GerberPcbLayerViewModel.isDrillLayer)
                    .flatMap((layer) => layer.drills || [])
            ),
            solderMask: GerberMaskOpeningClassifier.build(
                sourceLayers,
                drawnLayers
            )
        }
    }

    /**
     * Names the kind of object that a shape belongs to, as a viewer lists them.
     * @param {object} primitive Primitive model.
     * @param {object} layer Source layer.
     * @param {{ viaHoles?: GerberDrillIndex }} renderContext Render context.
     * @returns {string | undefined} Kind such as `tracks` or `solder-mask`.
     */
    static objectKey(primitive, layer, renderContext) {
        return GerberPcbLayerViewModel.isCopperLayer(layer)
            ? GerberCopperObjects.of(primitive, renderContext.viaHoles)
            : GerberPcbLayerViewModel.#layerObject(layer)?.key
    }

    /**
     * Builds app palette classes for one primitive.
     * @param {object} primitive Primitive model.
     * @param {object} layer Source layer.
     * @param {{ viaHoles?: GerberDrillIndex, solderMask?: GerberMaskOpeningClassifier }} [renderContext] Render context.
     * @returns {string}
     */
    static primitiveAppClasses(primitive, layer, renderContext = {}) {
        if (GerberPcbLayerViewModel.isCopperLayer(layer)) {
            return (
                COPPER_CLASSES[
                    GerberCopperObjects.of(primitive, renderContext.viaHoles)
                ] +
                GerberPcbLayerViewModel.#solderMaskAppClass(
                    primitive,
                    layer,
                    renderContext
                )
            )
        }

        return GerberPcbLayerViewModel.#layerObject(layer)?.shapeClass || ''
    }

    /**
     * Maps fabrication-space Y-up coordinates into SVG's Y-down viewport.
     * @param {{ minX: number, minY: number, width: number, height: number }} bounds Render bounds.
     * @param {'top' | 'bottom'} side Active board side.
     * @returns {string}
     */
    static coordinateTransform(bounds, side) {
        const maxY = GerberPcbLayerViewModel.#round(bounds.minY + bounds.height)
        const translateY = GerberPcbLayerViewModel.#round(bounds.minY + maxY)
        if (side !== 'bottom') {
            return 'translate(0 ' + translateY + ') scale(1 -1)'
        }

        const maxX = GerberPcbLayerViewModel.#round(bounds.minX + bounds.width)
        const translateX = GerberPcbLayerViewModel.#round(bounds.minX + maxX)
        return 'translate(' + translateX + ' ' + translateY + ') scale(-1 -1)'
    }

    /**
     * Returns true when a layer is a board outline/profile layer.
     * @param {object} layer Source layer.
     * @returns {boolean}
     */
    static isBoardOutlineLayer(layer) {
        return layer?.role === 'board-outline'
    }

    /**
     * Returns true when a layer contains copper artwork.
     * @param {object} layer Source layer.
     * @returns {boolean}
     */
    static isCopperLayer(layer) {
        return /(?:^|-)?copper$/u.test(String(layer?.role || ''))
    }

    /**
     * Returns true when a layer contains drill hits or slots.
     * @param {object} layer Source layer.
     * @returns {boolean}
     */
    static isDrillLayer(layer) {
        return /(?:^|-)?drill(?:-|$)/u.test(String(layer?.role || ''))
    }

    /**
     * Returns true when a layer contains silkscreen artwork.
     * @param {object} layer Source layer.
     * @returns {boolean}
     */
    static isSilkscreenLayer(layer) {
        return String(layer?.role || '').includes('silkscreen')
    }

    /**
     * Returns true when the layer belongs to the active board side.
     * @param {object} layer Source layer.
     * @param {'top' | 'bottom'} side Active board side.
     * @returns {boolean}
     */
    static isSurfaceLayer(layer, side) {
        return GerberPcbLayerViewModel.#layerSide(layer) === side
    }

    /**
     * Finds the kind of object that fills a whole layer.
     * @param {object} layer Source layer.
     * @returns {{ key: string, layerClass?: string, shapeClass?: string } | undefined} Kind and classes, or nothing for copper.
     */
    static #layerObject(layer) {
        const role = String(layer?.role || '')
        const known = LAYER_OBJECTS.find((object) => role.endsWith(object.role))
        if (known) return known

        // Copper between both sides has no role of its own.
        const { kind } = GerberCircuitJsonLayerSemantics.resolve(layer)
        return kind === 'copper' ? undefined : DOCUMENTATION
    }

    /**
     * Resolves a source layer to a board side.
     * @param {object} layer Source layer.
     * @returns {'top' | 'bottom' | 'both'}
     */
    static #layerSide(layer) {
        if (layer?.side === 'top' || layer?.side === 'bottom') {
            return layer.side
        }

        const role = String(layer?.role || '')
        if (role.startsWith('bottom-')) return 'bottom'
        if (role.startsWith('top-')) return 'top'
        return 'both'
    }

    /**
     * Builds a same-side solder-mask visibility class for copper primitives.
     * @param {object} primitive Copper primitive.
     * @param {object} layer Copper source layer.
     * @param {{ solderMask?: GerberMaskOpeningClassifier }} renderContext Render context.
     * @returns {string}
     */
    static #solderMaskAppClass(primitive, layer, renderContext) {
        const side = GerberPcbLayerViewModel.#layerSide(layer)
        if (!renderContext.solderMask?.hasMask(side)) return ''

        return renderContext.solderMask.isBare(primitive, side)
            ? ' pcb-copper--mask-open'
            : ' pcb-copper--mask-covered'
    }

    /**
     * Rounds an SVG coordinate.
     * @param {number} value Coordinate value.
     * @returns {number}
     */
    static #round(value) {
        return Number(Number(value || 0).toFixed(6))
    }
}
