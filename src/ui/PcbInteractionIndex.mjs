import { GerberArcSampler } from '../core/gerber/GerberArcSampler.mjs'
import { GerberBounds } from '../core/gerber/GerberBounds.mjs'
import { GerberPrimitiveBuilder } from '../core/gerber/GerberPrimitiveBuilder.mjs'
import { GerberPcbLayerViewModel } from './GerberPcbLayerViewModel.mjs'

/**
 * What an item stands for. It is kept beside the items, whose fields are fixed.
 * @type {WeakMap<object, { shape: object, objectKey: string, fileName: string }>}
 */
const ITEM_FACTS = new WeakMap()

/**
 * Builds simple PCB interaction items for Gerber render output.
 */
export class PcbInteractionIndex {
    /**
     * Builds interaction items for one Gerber document.
     * @param {object} documentModel Normalized Gerber document.
     * @param {{ renderMode?: string, layerId?: string, layerIds?: string[] }} [options] Build options.
     * @returns {object[]}
     */
    static build(documentModel, options = {}) {
        const layers = PcbInteractionIndex.#layers(documentModel, options)
        // Drills alone tell which flashes are vias.
        const renderContext = GerberPcbLayerViewModel.renderContext(
            layers.filter(GerberPcbLayerViewModel.isDrillLayer)
        )
        return layers.flatMap((layer) => [
            ...(layer.primitives || []).map((primitive, index) =>
                PcbInteractionIndex.#primitiveItem(
                    layer,
                    primitive,
                    index,
                    renderContext
                )
            ),
            ...(layer.drills || []).map((drill, index) =>
                PcbInteractionIndex.#drillItem(layer, drill, index)
            )
        ])
    }

    /**
     * Returns hit-test candidates for one point. Hidden items are not hit.
     * @param {object[]} items Interaction items as `build` returned them. Copies of them are only known by their layer id and their bounds.
     * @param {{ x?: unknown, y?: unknown }} point Board-space point.
     * @param {{ tolerance?: number, renderMode?: string, layerId?: string, layerIds?: string[], hiddenLayers?: string[], hiddenObjects?: string[] }} [options] Hit-test options: what the drawing shows, ids or file names of hidden layers, and hidden kinds of objects such as `tracks`.
     * @returns {object[]}
     */
    static hitTestItems(items, point, options = {}) {
        const x = Number(point?.x)
        const y = Number(point?.y)
        const tolerance = Number(options.tolerance || 0.2)
        if (!Number.isFinite(x) || !Number.isFinite(y)) {
            return []
        }

        const isShown = PcbInteractionIndex.#visibilityFilter(options)
        return (Array.isArray(items) ? items : []).filter((item) => {
            const facts = ITEM_FACTS.get(item)
            return (
                isShown(item, facts) &&
                PcbInteractionIndex.#contains(item.bounds, x, y, tolerance) &&
                PcbInteractionIndex.#touchesStroke(
                    facts?.shape,
                    x,
                    y,
                    tolerance
                )
            )
        })
    }

    /**
     * Creates the check whether the drawing shows an item.
     * @param {{ renderMode?: string, layerId?: string, layerIds?: string[], hiddenLayers?: string[], hiddenObjects?: string[] }} options Hit-test options.
     * @returns {(item: object, facts?: { objectKey: string, fileName: string }) => boolean}
     */
    static #visibilityFilter(options) {
        const hiddenObjects = PcbInteractionIndex.#names(options.hiddenObjects)
        const selectedLayerIds = PcbInteractionIndex.#selectedLayerIds(options)
        if (options.renderMode === 'separated' && selectedLayerIds.size) {
            // A drawing of chosen layers shows them even while they are hidden.
            return (item, facts) =>
                selectedLayerIds.has(String(item.layerId || '')) &&
                !hiddenObjects.has(facts?.objectKey)
        }

        const hiddenLayers = PcbInteractionIndex.#names(options.hiddenLayers)
        return (item, facts) =>
            !hiddenLayers.has(String(item.layerId || '')) &&
            !hiddenLayers.has(facts?.fileName) &&
            !hiddenObjects.has(facts?.objectKey)
    }

    /**
     * Returns a list of names as a set.
     * @param {unknown} names Names.
     * @returns {Set<string>}
     */
    static #names(names) {
        return new Set((Array.isArray(names) ? names : []).map(String))
    }

    /**
     * Resolves renderable layers.
     * @param {object} documentModel Normalized Gerber document.
     * @param {{ renderMode?: string, layerId?: string, layerIds?: string[] }} options Build options.
     * @returns {object[]}
     */
    static #layers(documentModel, options) {
        const layers = Array.isArray(documentModel?.pcb?.fabrication?.layers)
            ? documentModel.pcb.fabrication.layers
            : []
        const selectedLayerIds = PcbInteractionIndex.#selectedLayerIds(options)
        if (options.renderMode === 'separated' && selectedLayerIds.size) {
            return layers.filter((layer) =>
                selectedLayerIds.has(String(layer?.id || ''))
            )
        }

        return layers
    }

    /**
     * Resolves selected source-layer ids from render options.
     * @param {{ layerId?: string, layerIds?: string[] }} options Render options.
     * @returns {Set<string>}
     */
    static #selectedLayerIds(options) {
        const ids = Array.isArray(options.layerIds)
            ? options.layerIds.map(String).filter(Boolean)
            : []
        const singleId = String(options.layerId || '')
        if (!ids.length && singleId) {
            ids.push(singleId)
        }
        return new Set(ids)
    }

    /**
     * Builds one primitive interaction item.
     * @param {object} layer Source layer.
     * @param {object} primitive Primitive.
     * @param {number} index Primitive index.
     * @param {{ smallPlatedDrillCenters: Set<string> }} renderContext Render context.
     * @returns {object}
     */
    static #primitiveItem(layer, primitive, index, renderContext) {
        const item = {
            id: layer.id + '-primitive-' + index,
            sourceFormat: 'gerber',
            layerId: layer.id,
            role: layer.role,
            kind: primitive.type || 'primitive',
            bounds: PcbInteractionIndex.#primitiveBounds(primitive)
        }
        ITEM_FACTS.set(item, {
            shape: primitive,
            objectKey: GerberPcbLayerViewModel.objectKey(
                primitive,
                layer,
                renderContext
            ),
            fileName: layer.fileName
        })
        return item
    }

    /**
     * Builds one drill interaction item.
     * @param {object} layer Source layer.
     * @param {object} drill Drill hit.
     * @param {number} index Drill index.
     * @returns {object}
     */
    static #drillItem(layer, drill, index) {
        const item = {
            id: layer.id + '-drill-' + index,
            sourceFormat: 'gerber',
            layerId: layer.id,
            role: layer.role,
            kind: drill.type === 'slot' ? 'slot' : 'drill',
            bounds: PcbInteractionIndex.#drillBounds(drill)
        }
        ITEM_FACTS.set(item, {
            shape: drill,
            objectKey: 'holes',
            fileName: layer.fileName
        })
        return item
    }

    /**
     * Resolves the bounds of one drill hit or slot.
     * @param {object} drill Drill hit, which has one point, or slot with two ends.
     * @returns {{ minX: number, minY: number, maxX: number, maxY: number }}
     */
    static #drillBounds(drill) {
        const { x, y, x1 = x, y1 = y, x2 = x, y2 = y } = drill
        const bounds = new GerberBounds()
        bounds.includeSegment(x1, y1, x2, y2, Number(drill.diameter || 0) / 2)
        return PcbInteractionIndex.#plainBounds(bounds)
    }

    /**
     * Resolves primitive bounds.
     * @param {object} primitive Primitive.
     * @returns {{ minX: number, minY: number, maxX: number, maxY: number }}
     */
    static #primitiveBounds(primitive) {
        const bounds = new GerberBounds()
        GerberPrimitiveBuilder.includeBounds(bounds, primitive)
        return PcbInteractionIndex.#plainBounds(bounds)
    }

    /**
     * Copies collected bounds without rounding them.
     * @param {GerberBounds} bounds Collected bounds.
     * @returns {{ minX: number, minY: number, maxX: number, maxY: number }}
     */
    static #plainBounds(bounds) {
        return {
            minX: bounds.minX,
            minY: bounds.minY,
            maxX: bounds.maxX,
            maxY: bounds.maxY
        }
    }

    /**
     * Returns true when a point lies inside bounds.
     * @param {{ minX: number, minY: number, maxX: number, maxY: number }} bounds Item bounds.
     * @param {number} x Point X.
     * @param {number} y Point Y.
     * @param {number} tolerance Hit tolerance.
     * @returns {boolean}
     */
    static #contains(bounds, x, y, tolerance) {
        return (
            x >= bounds.minX - tolerance &&
            x <= bounds.maxX + tolerance &&
            y >= bounds.minY - tolerance &&
            y <= bounds.maxY + tolerance
        )
    }

    /**
     * Returns whether a point lies on a line, an arc, or a slot. The bounds of
     * slanted and round ones hold much empty space.
     * @param {object | undefined} shape Shape of the item.
     * @param {number} x Point X.
     * @param {number} y Point Y.
     * @param {number} tolerance Hit tolerance.
     * @returns {boolean} Always true for other shapes.
     */
    static #touchesStroke(shape, x, y, tolerance) {
        if (!['line', 'arc', 'slot'].includes(shape?.type)) return true

        const reach = Number(shape.width ?? shape.diameter ?? 0) / 2 + tolerance
        const points = GerberArcSampler.points(shape)
        return points
            .slice(1)
            .some(
                (end, index) =>
                    PcbInteractionIndex.#distance(points[index], end, x, y) <=
                    reach
            )
    }

    /**
     * Returns the distance of a point from a straight line between two ends.
     * @param {{ x: number, y: number }} from Start of the line.
     * @param {{ x: number, y: number }} to End of the line.
     * @param {number} x Point X.
     * @param {number} y Point Y.
     * @returns {number}
     */
    static #distance(from, to, x, y) {
        const dx = to.x - from.x
        const dy = to.y - from.y
        const lengthSquared = dx * dx + dy * dy
        const along = lengthSquared
            ? ((x - from.x) * dx + (y - from.y) * dy) / lengthSquared
            : 0
        const part = Math.min(1, Math.max(0, along))
        return Math.hypot(x - from.x - part * dx, y - from.y - part * dy)
    }
}
