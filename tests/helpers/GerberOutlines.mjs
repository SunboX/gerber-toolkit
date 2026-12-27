import { GerberFiles } from './GerberFiles.mjs'

const { at, gerber } = GerberFiles

/**
 * Stroke of an outline: from a point to another one, straight or around a
 * center against the clock.
 * @typedef {{ from: number[], to: number[], center?: number[], clockwise?: boolean }} Stroke
 */

/** Draws invented outlines, in one go or as loose strokes. */
export class GerberOutlines {
    /**
     * Returns the edges of a polygon.
     * @param {number[][]} points Corners in millimeters.
     * @returns {Stroke[]}
     */
    static polygon(points) {
        return points.map((from, index) => ({
            from,
            to: points[(index + 1) % points.length]
        }))
    }

    /**
     * Returns the edges of a rectangle.
     * @param {number} x Left side.
     * @param {number} y Lower side.
     * @param {number} width Width.
     * @param {number} height Height.
     * @returns {Stroke[]}
     */
    static rectangle(x, y, width, height) {
        return GerberOutlines.polygon([
            [x, y],
            [x + width, y],
            [x + width, y + height],
            [x, y + height]
        ])
    }

    /**
     * Returns a rectangle with round corners.
     * @param {number} width Width.
     * @param {number} height Height.
     * @param {number} radius Radius of the corners.
     * @returns {Stroke[]}
     */
    static rounded(width, height, radius) {
        const corners = [
            [width - radius, radius, -90],
            [width - radius, height - radius, 0],
            [radius, height - radius, 90],
            [radius, radius, 180]
        ]
        const point = ([x, y], degrees) => [
            x + radius * Math.round(Math.cos((degrees * Math.PI) / 180)),
            y + radius * Math.round(Math.sin((degrees * Math.PI) / 180))
        ]
        return corners.flatMap(([x, y, start], index) => {
            const [nextX, nextY] = corners[(index + 1) % corners.length]
            const end = point([x, y], start + 90)
            return [
                { from: point([x, y], start), to: end, center: [x, y] },
                { from: end, to: point([nextX, nextY], start + 90) }
            ]
        })
    }

    /**
     * Returns a circle in one stroke.
     * @param {number} x X of the center.
     * @param {number} y Y of the center.
     * @param {number} radius Radius.
     * @returns {Stroke[]}
     */
    static circle(x, y, radius) {
        const start = [x + radius, y]
        return [{ from: start, to: start, center: [x, y] }]
    }

    /**
     * Turns a stroke round.
     * @param {Stroke} stroke Stroke.
     * @returns {Stroke}
     */
    static turned({ from, to, center, clockwise = false }) {
        return {
            from: to,
            to: from,
            ...(center ? { center, clockwise: !clockwise } : {})
        }
    }

    /**
     * Mixes strokes and turns half of them round.
     * @param {Stroke[]} strokes Strokes.
     * @param {() => number} random Numbers from 0 to 1.
     * @returns {Stroke[]}
     */
    static loose(strokes, random) {
        return strokes
            .map((stroke) => ({ stroke, place: random() }))
            .sort((left, right) => left.place - right.place)
            .map(({ stroke }) =>
                random() < 0.5 ? GerberOutlines.turned(stroke) : stroke
            )
    }

    /**
     * Writes strokes as a Gerber file. The pen goes up between strokes that do
     * not follow each other.
     * @param {Stroke[]} strokes Strokes.
     * @param {string} [statement] Line that states the function of the file.
     * @returns {string} File.
     */
    static file(strokes, statement = '%TF.FileFunction,Profile,NP*%') {
        let end = []
        return gerber('', [
            statement,
            '%ADD10C,0.100*%',
            'D10*',
            ...strokes.flatMap(({ from, to, center, clockwise }) => {
                const jump = from.join() !== end.join()
                end = to
                return [
                    ...(jump ? [`${at(...from)}D02*`] : []),
                    ...(center
                        ? [
                              clockwise ? 'G02*' : 'G03*',
                              `${at(...to)}I${Math.round((center[0] - from[0]) * 1000)}` +
                                  `J${Math.round((center[1] - from[1]) * 1000)}D01*`,
                              'G01*'
                          ]
                        : [`${at(...to)}D01*`])
                ]
            })
        ])
    }

    /**
     * Writes a copper file with a pad every four millimeters.
     * @param {number[][]} boxes X, Y, width, and height of the boards.
     * @param {number[][]} [free] Boxes without pads.
     * @returns {string} File.
     */
    static pads(boxes, free = []) {
        const isFree = (x, y) =>
            free.some(
                ([left, low, width, height]) =>
                    x >= left &&
                    x <= left + width &&
                    y >= low &&
                    y <= low + height
            )
        const flashes = []
        for (const [left, low, width, height] of boxes) {
            for (let x = left + 2; x < left + width; x += 4) {
                for (let y = low + 2; y < low + height; y += 4) {
                    if (!isFree(x, y)) flashes.push(`${at(x, y)}D03*`)
                }
            }
        }
        return gerber('Copper,L1,Top', ['%ADD10C,0.500*%', 'D10*', ...flashes])
    }
}
