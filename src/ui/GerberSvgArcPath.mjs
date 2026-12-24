import { GerberArcSampler } from '../core/gerber/GerberArcSampler.mjs'

/**
 * Writes Gerber arcs as commands of an SVG path.
 */
export class GerberSvgArcPath {
    /**
     * Returns the commands that lead from the start of an arc to its end. SVG
     * leaves out an arc that ends where it starts, and it finds the center of
     * nearly closed arcs only roughly. So an arc that turns further than a half
     * circle becomes two.
     * @param {object} arc Gerber arc primitive in the coordinates of its file.
     * @returns {string}
     */
    static commands(arc) {
        const radius = GerberSvgArcPath.#round(
            Math.hypot(Number(arc?.i || 0), Number(arc?.j || 0))
        )
        // The coordinates of a file count upwards, so a positive turn in them is
        // one against the clock. Without a radius, the way is straight or a dot.
        const sweep = arc?.clockwise === true ? 0 : 1
        const command =
            radius > 0 ? `A ${radius} ${radius} 0 0 ${sweep} ` : 'L '
        return GerberArcSampler.pieces(arc, Math.PI)
            .map(
                ({ x2, y2 }) =>
                    command +
                    GerberSvgArcPath.#round(x2) +
                    ' ' +
                    GerberSvgArcPath.#round(y2)
            )
            .join(' ')
    }

    /**
     * Rounds a numeric value for deterministic compact SVG output.
     * @param {number} value Number.
     * @returns {number}
     */
    static #round(value) {
        return Number(Number(value || 0).toFixed(6))
    }
}
