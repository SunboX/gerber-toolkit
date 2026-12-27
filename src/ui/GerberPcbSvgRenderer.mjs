import { GerberCircuitJsonMacroImages } from '../convergence/GerberCircuitJsonMacroImages.mjs'
import { GerberBounds } from '../core/gerber/GerberBounds.mjs'
import { GerberFlashParts } from '../core/gerber/GerberFlashParts.mjs'
import { GerberPrimitiveBuilder } from '../core/gerber/GerberPrimitiveBuilder.mjs'
import { GerberBoardFillPathRenderer } from './GerberBoardFillPathRenderer.mjs'
import { GerberPcbLayerViewModel } from './GerberPcbLayerViewModel.mjs'
import { GerberPcbSvgBounds } from './GerberPcbSvgBounds.mjs'
import { GerberPcbSvgClearMaskRenderer } from './GerberPcbSvgClearMaskRenderer.mjs'
import { GerberPcbSvgStyles } from './GerberPcbSvgStyles.mjs'
import { GerberSvgArcPath } from './GerberSvgArcPath.mjs'
import { GerberSvgFlashPath } from './GerberSvgFlashPath.mjs'

const MASK_PADDING = 1

/**
 * Renders Gerber fabrication documents to deterministic SVG.
 */
export class GerberPcbSvgRenderer {
    /**
     * Renders one Gerber PCB document.
     * @param {object} documentModel Normalized Gerber document.
     * @param {{ renderMode?: 'composite' | 'separated', layerId?: string, layerIds?: string[], side?: 'top' | 'bottom' }} [options] Render options.
     * @returns {string}
     */
    static render(documentModel, options = {}) {
        const side = GerberPcbLayerViewModel.normalizeSide(options.side)
        const sourceLayers = GerberPcbSvgRenderer.#sourceLayers(documentModel)
        const renderMode =
            options.renderMode ||
            documentModel?.pcb?.fabrication?.renderMode ||
            'composite'
        const layers = GerberPcbSvgRenderer.#renderLayers(
            sourceLayers,
            { ...options, renderMode },
            side
        )
        const bounds = GerberPcbSvgBounds.resolve(documentModel, layers)
        const renderContext = GerberPcbLayerViewModel.renderContext(
            layers,
            sourceLayers
        )

        return (
            '<svg xmlns="http://www.w3.org/2000/svg" class="pcb-svg gerber-pcb-renderer" ' +
            'data-source-format="gerber" data-render-mode="' +
            GerberPcbSvgRenderer.#escape(renderMode) +
            '" data-render-side="' +
            GerberPcbSvgRenderer.#escape(side) +
            '" viewBox="' +
            [bounds.minX, bounds.minY, bounds.width, bounds.height].join(' ') +
            '">' +
            '<style>' +
            GerberPcbSvgStyles.render() +
            '</style>' +
            '<rect class="gerber-board-background" x="' +
            bounds.minX +
            '" y="' +
            bounds.minY +
            '" width="' +
            bounds.width +
            '" height="' +
            bounds.height +
            '" fill="none' +
            '" />' +
            '<g class="gerber-coordinate-space" transform="' +
            GerberPcbLayerViewModel.coordinateTransform(bounds, side) +
            '">' +
            GerberBoardFillPathRenderer.render(layers, sourceLayers) +
            // Boards flash the same few macros many times.
            GerberCircuitJsonMacroImages.during(() =>
                layers
                    .map((layer) =>
                        GerberPcbSvgRenderer.#renderLayer(
                            layer,
                            side,
                            renderContext,
                            renderMode
                        )
                    )
                    .join('')
            ) +
            '</g>' +
            '</svg>'
        )
    }

    /**
     * Returns the source layers that should be rendered.
     * @param {object[]} allLayers All source fabrication layers.
     * @param {{ renderMode?: string, layerId?: string, layerIds?: string[] }} options Render options.
     * @param {'top' | 'bottom'} side Active board side.
     * @returns {object[]}
     */
    static #renderLayers(allLayers, options, side) {
        const renderMode = options.renderMode || 'composite'

        const selectedLayerIds = GerberPcbSvgRenderer.#selectedLayerIds(options)
        if (renderMode === 'separated' && selectedLayerIds.size) {
            return allLayers.filter((layer) =>
                selectedLayerIds.has(String(layer?.id || ''))
            )
        }

        return [...allLayers]
            .filter((layer) =>
                GerberPcbLayerViewModel.isCompositeLayerVisible(layer, side)
            )
            .sort((a, b) => {
                return (
                    GerberPcbLayerViewModel.roleOrder(a, side) -
                    GerberPcbLayerViewModel.roleOrder(b, side)
                )
            })
    }

    /**
     * Resolves all source fabrication layers from a document.
     * @param {object} documentModel Normalized Gerber document.
     * @returns {object[]}
     */
    static #sourceLayers(documentModel) {
        return Array.isArray(documentModel?.pcb?.fabrication?.layers)
            ? documentModel.pcb.fabrication.layers
            : []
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
     * Renders one source layer.
     * @param {object} layer Source layer.
     * @param {'top' | 'bottom'} side Active board side.
     * @param {object} renderContext Render context.
     * @param {string} renderMode Active Gerber render mode.
     * @returns {string}
     */
    static #renderLayer(layer, side, renderContext, renderMode) {
        const className =
            'gerber-layer gerber-role-' +
            GerberPcbSvgRenderer.#classToken(layer.role) +
            GerberPcbLayerViewModel.layerAppClasses(layer, side, {
                renderMode
            })
        const primitiveContent = GerberPcbSvgRenderer.#renderLayerPrimitives(
            layer,
            renderContext
        )
        const drillContent = (layer.drills || [])
            .map((drill) => GerberPcbSvgRenderer.#renderDrill(drill, layer))
            .join('')

        return (
            '<g class="' +
            className +
            '" data-layer-id="' +
            GerberPcbSvgRenderer.#escape(layer.id) +
            '" data-file-name="' +
            GerberPcbSvgRenderer.#escape(layer.fileName) +
            '">' +
            primitiveContent +
            drillContent +
            '</g>'
        )
    }

    /**
     * Renders source primitives with Gerber dark/clear polarity composition.
     * @param {object} layer Source layer.
     * @param {object} renderContext Render context.
     * @returns {string}
     */
    static #renderLayerPrimitives(layer, renderContext) {
        const primitives = Array.isArray(layer?.primitives)
            ? layer.primitives
            : []
        const segments = GerberPcbSvgRenderer.#polaritySegments(primitives)

        return segments
            .map((segment, index) =>
                GerberPcbSvgRenderer.#renderPolaritySegment(
                    segment,
                    index,
                    layer,
                    renderContext
                )
            )
            .join('')
    }

    /**
     * Groups dark primitives with the later clear primitives that erase them.
     * One that lies beside a group changes nothing there. Without this, the
     * masks of a panel would hold the clear shapes of all of its boards.
     * @param {object[]} primitives Source primitives in file order.
     * @returns {{ primitives: object[], clearPrimitives: object[], bounds?: GerberBounds }[]}
     */
    static #polaritySegments(primitives) {
        const isClear = GerberPcbSvgRenderer.#isClearPrimitive
        if (!primitives.some(isClear)) {
            return [{ primitives, clearPrimitives: [] }]
        }

        const segments = []
        let activeSegment = null
        for (const primitive of primitives) {
            const bounds = new GerberBounds()
            GerberPrimitiveBuilder.includeBounds(bounds, primitive)
            if (isClear(primitive)) {
                for (const segment of segments) {
                    if (!segment.bounds.touches(bounds)) continue
                    segment.clearPrimitives.push(primitive)
                    if (segment === activeSegment) activeSegment = null
                }
                continue
            }

            if (!activeSegment) {
                activeSegment = {
                    primitives: [],
                    clearPrimitives: [],
                    bounds: new GerberBounds()
                }
                segments.push(activeSegment)
            }
            activeSegment.primitives.push(primitive)
            activeSegment.bounds.includeBounds(bounds)
        }

        return segments
    }

    /**
     * Renders one polarity-composed primitive segment.
     * @param {{ primitives: object[], clearPrimitives: object[], bounds?: GerberBounds }} segment Segment model.
     * @param {number} index Segment index.
     * @param {object} layer Source layer.
     * @param {object} renderContext Render context.
     * @returns {string}
     */
    static #renderPolaritySegment(segment, index, layer, renderContext) {
        const content = segment.primitives
            .map((primitive) =>
                GerberPcbSvgRenderer.#renderPrimitive(
                    primitive,
                    layer,
                    renderContext
                )
            )
            .join('')
        if (!segment.clearPrimitives.length) {
            return content
        }

        const maskId = GerberPcbSvgRenderer.#clearMaskId(layer, index)
        // A browser needs a surface of this size for each mask. The strokes of
        // outlines can be wider than those of their file.
        const { minX, minY, maxX, maxY } = segment.bounds
        const bounds = {
            minX: GerberPcbSvgRenderer.#round(minX - MASK_PADDING),
            minY: GerberPcbSvgRenderer.#round(minY - MASK_PADDING),
            width: GerberPcbSvgRenderer.#round(maxX - minX + MASK_PADDING * 2),
            height: GerberPcbSvgRenderer.#round(maxY - minY + MASK_PADDING * 2)
        }
        return (
            GerberPcbSvgClearMaskRenderer.render({
                maskId,
                clearPrimitives: segment.clearPrimitives,
                layer,
                renderContext,
                bounds,
                renderPrimitive: (primitive, sourceLayer, context) =>
                    GerberPcbSvgRenderer.#renderPrimitive(
                        primitive,
                        sourceLayer,
                        context
                    )
            }) +
            '<g mask="url(#' +
            maskId +
            ')">' +
            content +
            '</g>'
        )
    }

    /**
     * Returns a stable mask id for one layer segment.
     * @param {object} layer Source layer.
     * @param {number} index Segment index.
     * @returns {string}
     */
    static #clearMaskId(layer, index) {
        const suffix = index > 0 ? '-' + index : ''
        return (
            'gerber-clear-mask-' +
            GerberPcbSvgRenderer.#classToken(layer?.id || layer?.fileName) +
            suffix
        )
    }

    /**
     * Returns true when a primitive subtracts from the current layer image.
     * @param {object} primitive Source primitive.
     * @returns {boolean}
     */
    static #isClearPrimitive(primitive) {
        return String(primitive?.polarity || 'dark') === 'clear'
    }

    /**
     * Renders one primitive.
     * @param {object} primitive Primitive model.
     * @param {object} layer Source layer.
     * @param {object} renderContext Render context.
     * @returns {string}
     */
    static #renderPrimitive(primitive, layer, renderContext) {
        if (primitive.shape === 'macro' || primitive.hole) {
            return GerberPcbSvgRenderer.#renderFlashImage(
                primitive,
                layer,
                renderContext
            )
        }

        if (primitive.shape === 'block') {
            return GerberPcbSvgRenderer.#renderBlockFlash(
                primitive,
                layer,
                renderContext
            )
        }

        if (primitive.type === 'line') {
            return (
                '<line class="' +
                GerberPcbSvgRenderer.#primitiveClass(
                    primitive,
                    'gerber-line',
                    layer,
                    renderContext
                ) +
                '"' +
                GerberPcbSvgRenderer.#primitiveAttributes(primitive) +
                ' x1="' +
                primitive.x1 +
                '" y1="' +
                primitive.y1 +
                '" x2="' +
                primitive.x2 +
                '" y2="' +
                primitive.y2 +
                '" stroke-width="' +
                primitive.width +
                '" />'
            )
        }

        if (primitive.type === 'arc') {
            return GerberPcbSvgRenderer.#renderArc(
                primitive,
                layer,
                renderContext
            )
        }

        if (primitive.type === 'region') {
            return GerberPcbSvgRenderer.#renderRegion(
                primitive,
                layer,
                renderContext
            )
        }

        if (primitive.shape === 'rect' || primitive.shape === 'obround') {
            return GerberPcbSvgRenderer.#renderRectFlash(
                primitive,
                layer,
                renderContext
            )
        }

        if (primitive.shape === 'polygon') {
            return GerberPcbSvgRenderer.#renderPolygonFlash(
                primitive,
                layer,
                renderContext
            )
        }

        return (
            '<circle class="' +
            GerberPcbSvgRenderer.#primitiveClass(
                primitive,
                'gerber-flash gerber-flash-circle',
                layer,
                renderContext
            ) +
            '"' +
            GerberPcbSvgRenderer.#primitiveAttributes(primitive) +
            ' cx="' +
            primitive.x +
            '" cy="' +
            primitive.y +
            '" r="' +
            primitive.diameter / 2 +
            '" />'
        )
    }

    /**
     * Renders one arc primitive.
     * @param {object} primitive Arc primitive.
     * @param {object} layer Source layer.
     * @param {object} renderContext Render context.
     * @returns {string}
     */
    static #renderArc(primitive, layer, renderContext) {
        return (
            '<path class="' +
            GerberPcbSvgRenderer.#primitiveClass(
                primitive,
                'gerber-arc',
                layer,
                renderContext
            ) +
            '"' +
            GerberPcbSvgRenderer.#primitiveAttributes(primitive) +
            ' d="M ' +
            primitive.x1 +
            ' ' +
            primitive.y1 +
            ' ' +
            GerberSvgArcPath.commands(primitive) +
            '" stroke-width="' +
            primitive.width +
            '" />'
        )
    }

    /**
     * Renders a region primitive.
     * @param {object} primitive Region primitive.
     * @param {object} layer Source layer.
     * @param {object} renderContext Render context.
     * @returns {string}
     */
    static #renderRegion(primitive, layer, renderContext) {
        const points = (primitive.points || [])
            .map((point) => point.x + ',' + point.y)
            .join(' ')
        return (
            '<polygon class="' +
            GerberPcbSvgRenderer.#primitiveClass(
                primitive,
                'gerber-region',
                layer,
                renderContext
            ) +
            '"' +
            GerberPcbSvgRenderer.#primitiveAttributes(primitive) +
            ' points="' +
            points +
            '" />'
        )
    }

    /**
     * Renders a flash with straight sides, or one with two round ends.
     * @param {object} primitive Flash primitive.
     * @param {object} layer Source layer.
     * @param {object} renderContext Render context.
     * @returns {string}
     */
    static #renderRectFlash(primitive, layer, renderContext) {
        const { shape, x, y, width, height } = primitive
        // The parser has scaled the size, and a mirrored one looks the same.
        const rotation = Number(primitive.transform?.rotation || 0)
        const radius = Math.min(width, height) / 2
        return (
            '<rect class="' +
            GerberPcbSvgRenderer.#primitiveClass(
                primitive,
                'gerber-flash gerber-flash-' + shape,
                layer,
                renderContext
            ) +
            '"' +
            GerberPcbSvgRenderer.#primitiveAttributes(primitive) +
            (rotation
                ? ' transform="rotate(' + rotation + ' ' + x + ' ' + y + ')"'
                : '') +
            ' x="' +
            (x - width / 2) +
            '" y="' +
            (y - height / 2) +
            '" width="' +
            width +
            '" height="' +
            height +
            (shape === 'obround' ? '" rx="' + radius + '" ry="' + radius : '') +
            '" />'
        )
    }

    /**
     * Renders a polygon flash.
     * @param {object} primitive Flash primitive.
     * @param {object} layer Source layer.
     * @param {object} renderContext Render context.
     * @returns {string}
     */
    static #renderPolygonFlash(primitive, layer, renderContext) {
        const [{ points }] = GerberFlashParts.shapes(
            GerberFlashParts.of(primitive)
        )
        const transform = GerberFlashParts.transform(primitive)
        const corners = points.map((point) => {
            const { x, y } = GerberPrimitiveBuilder.transformPoint(
                point,
                transform,
                primitive.x,
                primitive.y
            )
            return (
                GerberPcbSvgRenderer.#round(x) +
                ',' +
                GerberPcbSvgRenderer.#round(y)
            )
        })
        return (
            '<polygon class="' +
            GerberPcbSvgRenderer.#primitiveClass(
                primitive,
                'gerber-flash gerber-flash-polygon',
                layer,
                renderContext
            ) +
            '"' +
            GerberPcbSvgRenderer.#primitiveAttributes(primitive) +
            ' points="' +
            corners.join(' ') +
            '" />'
        )
    }

    /**
     * Renders the flash of a macro or of an aperture with a hole. All of its
     * parts are one path, so they have one color, and cleared places are empty.
     * @param {object} primitive Flash primitive.
     * @param {object} layer Source layer.
     * @param {object} renderContext Render context.
     * @returns {string}
     */
    static #renderFlashImage(primitive, layer, renderContext) {
        const data = GerberSvgFlashPath.data(primitive)
        if (!data) return ''

        const { shape, name } = primitive
        return (
            '<path class="' +
            GerberPcbSvgRenderer.#primitiveClass(
                primitive,
                'gerber-flash gerber-flash-' + shape,
                layer,
                renderContext
            ) +
            (shape === 'macro'
                ? '" data-macro-name="' +
                  GerberPcbSvgRenderer.#escape(name || '')
                : '') +
            '"' +
            GerberPcbSvgRenderer.#primitiveAttributes(primitive) +
            GerberPcbSvgRenderer.#transformAttribute(primitive) +
            ' d="' +
            data +
            '" />'
        )
    }

    /**
     * Renders an aperture block flash.
     * @param {object} primitive Block flash primitive.
     * @param {object} layer Source layer.
     * @param {object} renderContext Render context.
     * @returns {string}
     */
    static #renderBlockFlash(primitive, layer, renderContext) {
        const content = (primitive.primitives || [])
            .map((child) =>
                GerberPcbSvgRenderer.#renderPrimitive(
                    child,
                    layer,
                    renderContext
                )
            )
            .join('')
        // A block can be a whole board. Its shapes tell what they are, so a page
        // that hides pads keeps the tracks of the block.
        return (
            '<g class="gerber-primitive gerber-flash gerber-flash-block' +
            ' gerber-polarity-' +
            GerberPcbSvgRenderer.#classToken(primitive.polarity || 'dark') +
            '"' +
            GerberPcbSvgRenderer.#primitiveAttributes(primitive) +
            GerberPcbSvgRenderer.#transformAttribute(primitive) +
            '>' +
            content +
            '</g>'
        )
    }

    /**
     * Renders one drill hit.
     * @param {object} drill Drill hit.
     * @param {object} layer Source layer.
     * @returns {string}
     */
    static #renderDrill(drill, layer) {
        const className =
            (drill.plated
                ? 'gerber-drill gerber-drill-plated'
                : 'gerber-drill gerber-drill-nonplated') +
            ' pcb-via-drill pcb-pad-drill'
        if (drill.type === 'slot') {
            return (
                '<line class="' +
                className +
                ' gerber-slot" data-layer-id="' +
                GerberPcbSvgRenderer.#escape(layer.id) +
                '" x1="' +
                drill.x1 +
                '" y1="' +
                drill.y1 +
                '" x2="' +
                drill.x2 +
                '" y2="' +
                drill.y2 +
                '" stroke-width="' +
                drill.diameter +
                '" />'
            )
        }
        return (
            '<circle class="' +
            className +
            '" data-layer-id="' +
            GerberPcbSvgRenderer.#escape(layer.id) +
            '" cx="' +
            drill.x +
            '" cy="' +
            drill.y +
            '" r="' +
            drill.diameter / 2 +
            '" />'
        )
    }

    /**
     * Builds a primitive class list with polarity.
     * @param {object} primitive Primitive model.
     * @param {string} extra Extra class names.
     * @param {object} layer Source layer.
     * @param {object} renderContext Render context.
     * @returns {string}
     */
    static #primitiveClass(primitive, extra, layer, renderContext) {
        const polarity = primitive.polarity || 'dark'
        return (
            'gerber-primitive ' +
            extra +
            GerberPcbLayerViewModel.primitiveAppClasses(
                primitive,
                layer,
                renderContext
            ) +
            ' gerber-polarity-' +
            GerberPcbSvgRenderer.#classToken(polarity)
        )
    }

    /**
     * Builds data attributes shared by primitives.
     * @param {object} primitive Primitive model.
     * @returns {string}
     */
    static #primitiveAttributes(primitive) {
        const polarity = primitive.polarity || 'dark'
        return ' data-polarity="' + GerberPcbSvgRenderer.#escape(polarity) + '"'
    }

    /**
     * Builds the attribute that mirrors, scales, and turns a flash and moves it
     * to its place.
     * @param {object} primitive Flash of a macro, an aperture with a hole, or a block.
     * @returns {string}
     */
    static #transformAttribute(primitive) {
        const { x = 0, y = 0, shape } = primitive
        const { mirror, rotation, scale } =
            GerberFlashParts.transform(primitive)
        const size = Number(scale || 1)
        const scaleX = mirror === 'x' || mirror === 'xy' ? -size : size
        const scaleY = mirror === 'y' || mirror === 'xy' ? -size : size
        const steps = [
            Number(rotation) ? 'rotate(' + rotation + ')' : '',
            scaleX !== 1 || scaleY !== 1
                ? 'scale(' + scaleX + ' ' + scaleY + ')'
                : ''
        ].filter(Boolean)
        const isPlaced = shape === 'block'
        // The shapes of a block are at its place already.
        if ((x || y) && (steps.length || !isPlaced)) {
            steps.unshift('translate(' + x + ' ' + y + ')')
            if (isPlaced) steps.push('translate(' + -x + ' ' + -y + ')')
        }
        return steps.length ? ' transform="' + steps.join(' ') + '"' : ''
    }

    /**
     * Converts text into a class-name token.
     * @param {string} text Source text.
     * @returns {string}
     */
    static #classToken(text) {
        return String(text || 'layer')
            .toLowerCase()
            .replace(/[^a-z0-9]+/gu, '-')
            .replace(/^-|-$/gu, '')
    }

    /**
     * Escapes text for HTML attributes.
     * @param {string} text Source text.
     * @returns {string}
     */
    static #escape(text) {
        return String(text || '')
            .replace(/&/gu, '&amp;')
            .replace(/"/gu, '&quot;')
            .replace(/</gu, '&lt;')
            .replace(/>/gu, '&gt;')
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
