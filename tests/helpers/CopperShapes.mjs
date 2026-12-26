import { GerberFiles } from './GerberFiles.mjs'

const { at, excellon } = GerberFiles

const RADIANS = Math.PI / 180

/**
 * @typedef {object} CopperShape
 * @property {string} aperture Aperture without its number.
 * @property {string[]} commands Commands that draw the shape with it.
 * @property {number[]} box Left, lower, right, and upper side of a box around the shape.
 * @property {(x: number, y: number) => number} distance Distance of a place from the edge, negative inside.
 */

/**
 * @typedef {object} DrilledShape
 * @property {number} diameter Diameter of the tool.
 * @property {string} command Command that drills the hole or slot.
 * @property {(x: number, y: number) => number} distance Distance of a place from the edge, negative inside.
 */

/** Invents copper and holes that know their commands and their true edge. All sizes are millimeters. */
export class CopperShapes {
    /**
     * Draws a straight stroke with a round pen.
     * @param {number} x1 Start X.
     * @param {number} y1 Start Y.
     * @param {number} x2 End X.
     * @param {number} y2 End Y.
     * @param {number} width Width of the pen.
     * @returns {CopperShape}
     */
    static line(x1, y1, x2, y2, width) {
        const half = width / 2
        return {
            aperture: `C,${width.toFixed(3)}`,
            commands: ['G01*', `${at(x1, y1)}D02*`, `${at(x2, y2)}D01*`],
            box: [
                Math.min(x1, x2) - half,
                Math.min(y1, y2) - half,
                Math.max(x1, x2) + half,
                Math.max(y1, y2) + half
            ],
            distance: (x, y) =>
                CopperShapes.#toSegment(x, y, [x1, y1, x2, y2]) - half
        }
    }

    /**
     * Draws a stroke with a round pen that turns around a place.
     * @param {number} x Place X.
     * @param {number} y Place Y.
     * @param {number} length Length between the middles of both ends.
     * @param {number} angle Turn in degrees.
     * @param {number} width Width of the pen.
     * @returns {CopperShape}
     */
    static turned(x, y, length, angle, width) {
        const [runX, runY] = CopperShapes.#run(length / 2, angle)
        return CopperShapes.line(x - runX, y - runY, x + runX, y + runY, width)
    }

    /**
     * Draws an arc with a round pen.
     * @param {number} x Center X.
     * @param {number} y Center Y.
     * @param {number} radius Radius of its middle line.
     * @param {number} from Start angle in degrees.
     * @param {number} sweep Degrees that it runs, negative for clockwise. Less than a full turn.
     * @param {number} width Width of the pen.
     * @returns {CopperShape}
     */
    static arc(x, y, radius, from, sweep, width) {
        const ends = [from, from + sweep].map((angle) => {
            const [runX, runY] = CopperShapes.#run(radius, angle)
            return [x + runX, y + runY]
        })
        const [[startX, startY], [endX, endY]] = ends
        const center = [x - startX, y - startY].map((value) =>
            Math.round(value * 1000)
        )
        const reach = radius + width / 2
        return {
            aperture: `C,${width.toFixed(3)}`,
            commands: [
                `${at(startX, startY)}D02*`,
                sweep > 0 ? 'G03*' : 'G02*',
                `${at(endX, endY)}I${center[0]}J${center[1]}D01*`
            ],
            box: [x - reach, y - reach, x + reach, y + reach],
            distance: (placeX, placeY) => {
                const angle =
                    Math.atan2(placeY - y, placeX - x) / RADIANS - from
                const turned = (((angle * Math.sign(sweep)) % 360) + 360) % 360
                const toMiddle =
                    turned <= Math.abs(sweep)
                        ? Math.abs(Math.hypot(placeX - x, placeY - y) - radius)
                        : Math.min(
                              ...ends.map(([endX, endY]) =>
                                  Math.hypot(placeX - endX, placeY - endY)
                              )
                          )
                return toMiddle - width / 2
            }
        }
    }

    /**
     * Flashes a long round pad with the size of a turned stroke.
     * @param {number} x Middle X.
     * @param {number} y Middle Y.
     * @param {number} length Length between the middles of both ends.
     * @param {number} angle Turn in degrees.
     * @param {number} width Width of the pad.
     * @returns {CopperShape}
     */
    static flash(x, y, length, angle, width) {
        const long = (length + width).toFixed(3)
        return {
            ...CopperShapes.turned(x, y, length, angle, width),
            aperture: `O,${long}X${width.toFixed(3)}`,
            commands: [`%LR${angle}*%`, `${at(x, y)}D03*`, '%LR0*%']
        }
    }

    /**
     * Drills a round hole.
     * @param {number} x Middle X.
     * @param {number} y Middle Y.
     * @param {number} diameter Diameter.
     * @returns {DrilledShape}
     */
    static hole(x, y, diameter) {
        return {
            diameter,
            command: `X${x.toFixed(3)}Y${y.toFixed(3)}`,
            distance: (placeX, placeY) =>
                Math.hypot(placeX - x, placeY - y) - diameter / 2
        }
    }

    /**
     * Drills a slot that turns around a place.
     * @param {number} x Middle X.
     * @param {number} y Middle Y.
     * @param {number} length Length between the middles of both ends.
     * @param {number} angle Turn in degrees.
     * @param {number} diameter Width of the slot.
     * @returns {DrilledShape}
     */
    static slot(x, y, length, angle, diameter) {
        const [runX, runY] = CopperShapes.#run(length / 2, angle)
        const ends = [x - runX, y - runY, x + runX, y + runY]
        const [x1, y1, x2, y2] = ends.map((value) => value.toFixed(3))
        return {
            diameter,
            command: `X${x1}Y${y1}G85X${x2}Y${y2}`,
            distance: (placeX, placeY) =>
                CopperShapes.#toSegment(placeX, placeY, ends) - diameter / 2
        }
    }

    /**
     * Writes the commands of a layer.
     * @param {CopperShape[]} shapes Shapes in their order.
     * @param {number} [first] Number of the first aperture.
     * @returns {string[]} Apertures and drawing commands.
     */
    static commands(shapes, first = 10) {
        const apertures = [...new Set(shapes.map(({ aperture }) => aperture))]
        const codeOf = (aperture) => first + apertures.indexOf(aperture)
        return [
            ...apertures.map(
                (aperture) => `%ADD${codeOf(aperture)}${aperture}*%`
            ),
            ...shapes.flatMap(({ aperture, commands }) => [
                `D${codeOf(aperture)}*`,
                ...commands
            ])
        ]
    }

    /**
     * Writes a drill file.
     * @param {DrilledShape[]} holes Holes and slots.
     * @param {boolean} [isPlated] Whether they are plated.
     * @returns {string}
     */
    static drillFile(holes, isPlated = true) {
        const sizes = [...new Set(holes.map(({ diameter }) => diameter))]
        return excellon(
            isPlated ? 'Plated,1,2,PTH' : 'NonPlated,1,2,NPTH',
            sizes.map((size, index) => `T${index + 1}C${size.toFixed(3)}`),
            sizes.flatMap((size, index) => [
                `T${index + 1}`,
                ...holes
                    .filter(({ diameter }) => diameter === size)
                    .map(({ command }) => command)
            ])
        )
    }

    /**
     * Returns places all over a box around some shapes. They lie off all round
     * coordinates.
     * @param {CopperShape[]} shapes Shapes.
     * @param {number} step Distance between two places.
     * @returns {number[][]} Places.
     */
    static places(shapes, step) {
        const boxes = shapes.map(({ box }) => box)
        const [left, bottom] = [0, 1].map((side) =>
            Math.min(...boxes.map((box) => box[side]))
        )
        const [right, top] = [2, 3].map((side) =>
            Math.max(...boxes.map((box) => box[side]))
        )
        const places = []
        for (let x = left - step * 1.4142; x < right + step * 2; x += step) {
            for (let y = bottom - step * 1.7321; y < top + step * 2; y += step)
                places.push([x, y])
        }
        return places
    }

    /**
     * Returns how far a place lies from the segment between two points.
     * @param {number} x Place X.
     * @param {number} y Place Y.
     * @param {number[]} ends Both points.
     * @returns {number}
     */
    static #toSegment(x, y, [x1, y1, x2, y2]) {
        const [runX, runY] = [x2 - x1, y2 - y1]
        const square = runX * runX + runY * runY
        const share = square ? ((x - x1) * runX + (y - y1) * runY) / square : 0
        const inside = Math.min(Math.max(share, 0), 1)
        return Math.hypot(x - x1 - inside * runX, y - y1 - inside * runY)
    }

    /**
     * Returns the way in a direction.
     * @param {number} length Length.
     * @param {number} angle Direction in degrees.
     * @returns {number[]} X and Y.
     */
    static #run(length, angle) {
        return [
            length * Math.cos(angle * RADIANS),
            length * Math.sin(angle * RADIANS)
        ]
    }
}

Object.freeze(CopperShapes.prototype)
Object.freeze(CopperShapes)
