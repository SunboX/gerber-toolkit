import { GerberArcSampler } from './GerberArcSampler.mjs'
import { GerberFlashParts } from './GerberFlashParts.mjs'

/**
 * Appends Gerber primitives while applying repeat, metadata, and bounds.
 */
export class GerberPrimitiveBuilder {
    /**
     * Appends a primitive, expanding active step-repeat output.
     * @param {object} state Parser state.
     * @param {object} primitive Primitive.
     * @returns {void}
     */
    static append(state, primitive) {
        const decorated = GerberPrimitiveBuilder.decorate(state, primitive)
        const repeat = state.stepRepeat
        if (!repeat) {
            GerberPrimitiveBuilder.#appendInstance(state, decorated)
            return
        }

        for (let yIndex = 0; yIndex < repeat.y; yIndex += 1) {
            for (let xIndex = 0; xIndex < repeat.x; xIndex += 1) {
                GerberPrimitiveBuilder.#appendInstance(
                    state,
                    GerberPrimitiveBuilder.#repeatInstance(
                        GerberPrimitiveBuilder.translate(
                            decorated,
                            xIndex * repeat.i,
                            yIndex * repeat.j
                        ),
                        repeat,
                        xIndex,
                        yIndex
                    )
                )
            }
        }
    }

    /**
     * Adds parser metadata to one primitive.
     * @param {object} state Parser state.
     * @param {object} primitive Primitive.
     * @returns {object}
     */
    static decorate(state, primitive) {
        const decorated = {
            ...primitive,
            polarity: primitive.polarity || state.polarity,
            attributes: GerberPrimitiveBuilder.cloneAttributes({
                file: state.attributes.file,
                aperture:
                    primitive.apertureAttributes ?? state.attributes.aperture,
                object: state.attributes.object
            })
        }
        delete decorated.apertureAttributes

        if (decorated.shape === 'block') {
            decorated.primitives = (decorated.primitives || []).map((child) =>
                GerberPrimitiveBuilder.translate(
                    child,
                    decorated.x || 0,
                    decorated.y || 0
                )
            )
        }

        return decorated
    }

    /**
     * Translates one primitive by a vector.
     * @param {object} primitive Primitive.
     * @param {number} dx X offset.
     * @param {number} dy Y offset.
     * @returns {object}
     */
    static translate(primitive, dx, dy) {
        const translated = GerberPrimitiveBuilder.clone(primitive)
        if (translated.x !== undefined) {
            translated.x = GerberPrimitiveBuilder.#round(translated.x + dx)
        }
        if (translated.y !== undefined) {
            translated.y = GerberPrimitiveBuilder.#round(translated.y + dy)
        }
        if (translated.x1 !== undefined) {
            translated.x1 = GerberPrimitiveBuilder.#round(translated.x1 + dx)
        }
        if (translated.y1 !== undefined) {
            translated.y1 = GerberPrimitiveBuilder.#round(translated.y1 + dy)
        }
        if (translated.x2 !== undefined) {
            translated.x2 = GerberPrimitiveBuilder.#round(translated.x2 + dx)
        }
        if (translated.y2 !== undefined) {
            translated.y2 = GerberPrimitiveBuilder.#round(translated.y2 + dy)
        }
        if (Array.isArray(translated.points)) {
            translated.points = translated.points.map((point) => ({
                x: GerberPrimitiveBuilder.#round(point.x + dx),
                y: GerberPrimitiveBuilder.#round(point.y + dy)
            }))
        }
        if (
            Array.isArray(translated.primitives) &&
            translated.shape !== 'macro'
        ) {
            translated.primitives = translated.primitives.map((child) =>
                GerberPrimitiveBuilder.translate(child, dx, dy)
            )
        }
        return translated
    }

    /**
     * Returns a snapshot of primitive-scoped attributes.
     * @param {object} state Parser state.
     * @returns {object}
     */
    static attributeSnapshot(state) {
        return GerberPrimitiveBuilder.cloneAttributes({
            file: state.attributes.file,
            aperture: state.attributes.aperture,
            object: state.attributes.object
        })
    }

    /**
     * Clones an attribute map.
     * @param {object} attributes Attribute map.
     * @returns {object}
     */
    static cloneAttributes(attributes) {
        return {
            file: { ...(attributes.file || {}) },
            aperture: { ...(attributes.aperture || {}) },
            object: { ...(attributes.object || {}) }
        }
    }

    /**
     * Returns a normalized aperture transformation snapshot.
     * @param {object} state Parser state.
     * @returns {{ mirror: string, rotation: number, scale: number }}
     */
    static transformSnapshot(state) {
        return {
            mirror: state.apertureTransform.mirror,
            rotation: GerberPrimitiveBuilder.#round(
                state.apertureTransform.rotation
            ),
            scale: Number(state.apertureTransform.scale || 1)
        }
    }

    /**
     * Clones a simple data object.
     * @param {object} value Object value.
     * @returns {object}
     */
    static clone(value) {
        return JSON.parse(JSON.stringify(value || {}))
    }

    /**
     * Assigns a distinct source-path identity to one step-repeat instance.
     * @param {object} primitive Expanded primitive.
     * @param {object} repeat Active step-repeat definition.
     * @param {number} xIndex Horizontal repeat index.
     * @param {number} yIndex Vertical repeat index.
     * @returns {object} Instance primitive.
     */
    static #repeatInstance(primitive, repeat, xIndex, yIndex) {
        if (!primitive.sourcePathId) return primitive
        return {
            ...primitive,
            sourcePathId: `${primitive.sourcePathId}:repeat_${repeat.sourceInstanceId}_${xIndex}_${yIndex}`
        }
    }

    /**
     * Appends one already-expanded primitive.
     * @param {object} state Parser state.
     * @param {object} primitive Primitive.
     * @returns {void}
     */
    static #appendInstance(state, primitive) {
        state.primitives.push(primitive)
        GerberPrimitiveBuilder.includeBounds(state.bounds, primitive)
    }

    /**
     * Includes one positioned primitive in bounds.
     * @param {object} bounds Bounds accumulator.
     * @param {object} primitive Primitive.
     * @param {(point: { x: number, y: number }) => { x: number, y: number }} [move] Moves points of a flashed block to their place.
     * @param {number} [scale] Scale of the block.
     * @returns {void}
     */
    static includeBounds(bounds, primitive, move = null, scale = 1) {
        const { type, shape, x, y, transform } = primitive
        const radius = (Number(primitive.width || 0) * scale) / 2
        const include = (point, reach) => {
            const place = move ? move(point) : point
            bounds.includePoint(place.x, place.y, reach)
        }

        if (type === 'line') {
            include({ x: primitive.x1, y: primitive.y1 }, radius)
            include({ x: primitive.x2, y: primitive.y2 }, radius)
        } else if (type === 'arc') {
            // The outermost points of a turned arc are not those of the arc.
            const points = move
                ? GerberArcSampler.points(primitive)
                : GerberArcSampler.extrema(primitive)
            for (const point of points) include(point, radius)
        } else if (type === 'region') {
            for (const point of primitive.points || []) include(point)
        } else if (shape === 'block') {
            const moveChild = (point) => {
                const place = GerberPrimitiveBuilder.transformPoint(
                    { x: point.x - x, y: point.y - y },
                    transform,
                    x,
                    y
                )
                return move ? move(place) : place
            }
            for (const child of primitive.primitives || []) {
                GerberPrimitiveBuilder.includeBounds(
                    bounds,
                    child,
                    moveChild,
                    scale * Number(transform?.scale || 1)
                )
            }
        } else {
            const own = GerberFlashParts.transform(primitive)
            GerberPrimitiveBuilder.#includeShapes(
                GerberFlashParts.shapes(GerberFlashParts.of(primitive)),
                (point, reach) =>
                    include(
                        GerberPrimitiveBuilder.transformPoint(point, own, x, y),
                        reach * scale * Number(own.scale || 1)
                    )
            )
        }
    }

    /**
     * Includes the shapes of a flash in bounds. What clears adds nothing.
     * @param {import('./GerberFlashParts.mjs').FlashShape[]} shapes Shapes.
     * @param {(point: { x: number, y: number }, reach: number) => void} include Includes a point and what is around it.
     * @returns {void}
     */
    static #includeShapes(shapes, include) {
        for (const { isClear, x, y, radius, points, shapes: inner } of shapes) {
            if (isClear) continue
            if (inner) GerberPrimitiveBuilder.#includeShapes(inner, include)
            else if (points) points.forEach((point) => include(point, 0))
            else if (radius) include({ x, y }, radius)
        }
    }

    /**
     * Applies LM/LS/LR to a local point and translates it to an origin.
     * @param {{ x?: number, y?: number }} point Local point.
     * @param {object} transform Aperture transform.
     * @param {number} originX Output origin X.
     * @param {number} originY Output origin Y.
     * @returns {{ x: number, y: number }} Transformed point.
     */
    static transformPoint(point, transform, originX, originY) {
        const mirror = String(transform?.mirror || 'none')
        const scale = Number(transform?.scale || 1)
        const x =
            Number(point.x || 0) *
            (mirror === 'x' || mirror === 'xy' ? -scale : scale)
        const y =
            Number(point.y || 0) *
            (mirror === 'y' || mirror === 'xy' ? -scale : scale)
        const radians = (Number(transform?.rotation || 0) * Math.PI) / 180
        return {
            x:
                Number(originX || 0) +
                x * Math.cos(radians) -
                y * Math.sin(radians),
            y:
                Number(originY || 0) +
                x * Math.sin(radians) +
                y * Math.cos(radians)
        }
    }

    /**
     * Rounds one numeric value.
     * @param {number} value Numeric value.
     * @returns {number}
     */
    static #round(value) {
        return Number(Number(value || 0).toFixed(6))
    }
}
