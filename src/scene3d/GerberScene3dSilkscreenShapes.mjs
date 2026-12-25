import { GerberCircuitJsonMacroImages } from '../convergence/GerberCircuitJsonMacroImages.mjs'
import { GerberFlashParts } from '../core/gerber/GerberFlashParts.mjs'
import { GerberPrimitiveBuilder } from '../core/gerber/GerberPrimitiveBuilder.mjs'
import { GerberScene3dDarkShapes } from './GerberScene3dDarkShapes.mjs'

/**
 * Lists what a silkscreen layer shows. A scene has strokes and areas for it,
 * but no flashes.
 */
export class GerberScene3dSilkscreenShapes {
    /**
     * Lists the dark shapes of a layer.
     * @param {object[] | undefined} primitives Shapes of the layer.
     * @returns {{ shape: object, image: number[][][][] | null }[]} Every shape as a line, an arc, or a region, and polygons in millimeters where it is none of them or not whole.
     */
    static of(primitives) {
        return GerberCircuitJsonMacroImages.during(() =>
            GerberScene3dDarkShapes.of(primitives).map(({ placed, rest }) => {
                const shape =
                    GerberScene3dSilkscreenShapes.#line(placed) || placed
                return {
                    shape,
                    image:
                        rest ||
                        (shape?.type === 'flash'
                            ? GerberScene3dDarkShapes.image(shape)
                            : null)
                }
            })
        )
    }

    /**
     * Returns the line that shows the same as a flash. A dot is a line without
     * a length.
     * @param {object} flash Shape.
     * @returns {object | null} Null for anything but a round or oblong flash.
     */
    static #line(flash) {
        const { type, shape, hole, x, y } = flash || {}
        if (type !== 'flash' || hole) return null
        if (shape !== 'circle' && shape !== 'obround') return null

        const [{ x1, y1, x2, y2, width, diameter }] = GerberFlashParts.of(flash)
        const place = (point) =>
            GerberPrimitiveBuilder.transformPoint(
                point,
                GerberFlashParts.transform(flash),
                x,
                y
            )
        const from = place({ x: x1, y: y1 })
        const to = place({ x: x2, y: y2 })
        return (width ?? diameter) > 0
            ? {
                  type: 'line',
                  x1: from.x,
                  y1: from.y,
                  x2: to.x,
                  y2: to.y,
                  width: width ?? diameter
              }
            : null
    }
}
