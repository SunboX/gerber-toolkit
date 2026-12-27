import { GerberScene3dLayerClassifier } from './GerberScene3dLayerClassifier.mjs'

/** So many places tell well enough where the shapes of a board lie. */
const MAX_PLACES = 1000
/** Shapes on an edge can start this far beside of it in millimeters. */
const EDGE_MM = 0.05

/** Places where layers show copper, holes, openings, or drawings. */
export class GerberScene3dShownPlaces {
    /** Lists of shapes and holes. */
    #shapes
    /** Places of some of them, once they are needed. */
    #places = null

    /**
     * Remembers the shapes of all layers beside the outline.
     * @param {object[]} layers Fabrication layers.
     */
    constructor(layers) {
        this.#shapes = layers
            .filter(
                (layer) =>
                    GerberScene3dLayerClassifier.isSceneLayer(layer) &&
                    !GerberScene3dLayerClassifier.isBoardOutline(layer)
            )
            .flatMap(({ primitives, drills }) => [
                primitives || [],
                drills || []
            ])
    }

    /**
     * Returns which share of the shapes a contour lies around.
     * @param {{ x: number, y: number }[]} contour Points of a closed contour.
     * @returns {number} From 0 to 1, or NaN when the layers show nothing.
     */
    shareInside(contour) {
        this.#places ??= this.#sample()
        const inside = this.#places.filter(({ x, y }) =>
            [-EDGE_MM, EDGE_MM].some((right) =>
                [-EDGE_MM, EDGE_MM].some((up) =>
                    GerberScene3dShownPlaces.#isInside(
                        contour,
                        x + right,
                        y + up
                    )
                )
            )
        )
        return inside.length / this.#places.length
    }

    /**
     * Returns the places of shapes that are spread evenly over all lists.
     * @returns {{ x: number, y: number }[]}
     */
    #sample() {
        const count = this.#shapes.reduce(
            (sum, shapes) => sum + shapes.length,
            0
        )
        const step = Math.max(1, count / MAX_PLACES)
        const places = []
        let next = 0
        for (const shapes of this.#shapes) {
            for (; next < shapes.length; next += step) {
                const shape = shapes[Math.floor(next)]
                const { x, y } = shape.points?.[0] || shape
                places.push({
                    x: Number(x ?? shape.x1),
                    y: Number(y ?? shape.y1)
                })
            }
            next -= shapes.length
        }
        return places
    }

    /**
     * Tells whether a place lies inside of a contour.
     * @param {{ x: number, y: number }[]} contour Points of a closed contour.
     * @param {number} x X of the place.
     * @param {number} y Y of the place.
     * @returns {boolean}
     */
    static #isInside(contour, x, y) {
        let inside = false
        let from = contour.at(-1)
        for (const to of contour) {
            if (
                from.y > y !== to.y > y &&
                x < from.x + ((to.x - from.x) * (y - from.y)) / (to.y - from.y)
            ) {
                inside = !inside
            }
            from = to
        }
        return inside
    }
}
