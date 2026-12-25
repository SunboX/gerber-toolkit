import { SvgPaint } from './SvgPaint.mjs'
import { SvgPaths } from './SvgPaths.mjs'

/** Tells which points of a board its drawing covers. */
export class SvgAreas {
    #paint

    /**
     * @param {string} markup Drawing of a board.
     */
    constructor(markup) {
        this.#paint = new SvgPaint(markup)
    }

    /**
     * Finds shapes by their classes and those of the elements around them.
     * @param {string} selector Classes such as `.pad`.
     * @returns {object[]} Shapes in the order of the drawing.
     */
    find(selector) {
        return this.#paint.find(selector)
    }

    /**
     * Tells whether shapes of the board are dark at a point: whether one covers
     * it, and none in the mask around that one clears it.
     * @param {number[]} point Point in the coordinates of the board.
     * @returns {boolean}
     */
    isDark(point) {
        const found = this.#paint
            .find('.gerber-primitive')
            .filter(({ tag }) => tag !== 'g')
            .filter((one) =>
                SvgAreas.#covers(one, SvgAreas.#toShape(one, point))
            )
            .map(SvgAreas.#around)
        const maskOf = (places) => places.find(({ tag }) => tag === 'mask')
        const clearing = found
            .filter(maskOf)
            .map((places) => `url(#${maskOf(places).attributes.get('id')})`)
        return found.some(
            (places) =>
                !maskOf(places) &&
                !places.some(({ attributes }) =>
                    clearing.includes(attributes.get('mask'))
                )
        )
    }

    /**
     * Tells whether a shape or a shape inside of it covers a point.
     * @param {object} shape Shape of the drawing.
     * @param {number[]} point Point in the coordinates of the board.
     * @returns {boolean}
     */
    covers(shape, point) {
        return this.#paint
            .find('')
            .filter((one) => one.tag !== 'g')
            .filter((one) => SvgAreas.#around(one).includes(shape))
            .some((one) => SvgAreas.#covers(one, SvgAreas.#toShape(one, point)))
    }

    /**
     * Lists an element and all elements around it.
     * @param {object} element Element of the drawing.
     * @returns {object[]}
     */
    static #around(element) {
        const { parent } = element
        return [element, ...(parent ? SvgAreas.#around(parent) : [])]
    }

    /**
     * Moves a point of the board into the coordinates of a shape.
     * @param {object | undefined} shape Shape of the drawing.
     * @param {number[]} point Point of the board.
     * @returns {number[]}
     */
    static #toShape(shape, point) {
        if (!shape || shape.classes.has('gerber-coordinate-space')) return point
        const steps = shape.attributes.get('transform')?.match(/\w+\([^)]*\)/gu)
        return (steps || []).reduce(
            ([x, y], step) => {
                const [name, values] = step.slice(0, -1).split('(')
                const [a, b = a, c = 0] = values.split(' ').map(Number)
                if (name === 'translate') return [x - a, y - b]
                if (name === 'scale') return [x / a, y / b]
                const [middleX, middleY] = values.includes(' ')
                    ? [b, c]
                    : [0, 0]
                const angle = (-a * Math.PI) / 180
                const [dx, dy] = [x - middleX, y - middleY]
                return [
                    middleX + dx * Math.cos(angle) - dy * Math.sin(angle),
                    middleY + dx * Math.sin(angle) + dy * Math.cos(angle)
                ]
            },
            SvgAreas.#toShape(shape.parent, point)
        )
    }

    /**
     * Tells whether a shape covers a point in its own coordinates.
     * @param {object} shape Shape without parts.
     * @param {number[]} point Point.
     * @returns {boolean}
     */
    static #covers({ tag, attributes }, [x, y]) {
        const [left, top, width, height, rx, cx, cy, r] = [
            'x',
            'y',
            'width',
            'height',
            'rx',
            'cx',
            'cy',
            'r'
        ].map((name) => Number(attributes.get(name) || 0))
        if (tag === 'circle') return Math.hypot(x - cx, y - cy) <= r
        if (tag === 'rect') {
            // The rest of a point outside of the area between round corners.
            const [restX, restY] = [
                Math.abs(x - left - width / 2) - width / 2 + rx,
                Math.abs(y - top - height / 2) - height / 2 + rx
            ].map((rest) => Math.max(rest, 0))
            return Math.hypot(restX, restY) <= rx
        }
        const rings =
            tag === 'path'
                ? SvgPaths.rings(attributes.get('d'))
                : [
                      attributes
                          .get('points')
                          .split(' ')
                          .map((point) => point.split(',').map(Number))
                  ]
        return rings.filter((ring) => SvgAreas.#surrounds(ring, x, y)).length %
            2
            ? true
            : false
    }

    /**
     * Tells whether a ring goes around a point.
     * @param {number[][]} ring Corners.
     * @param {number} x Point X.
     * @param {number} y Point Y.
     * @returns {boolean}
     */
    static #surrounds(ring, x, y) {
        const crossings = ring.filter(([x1, y1], index) => {
            const [x2, y2] = ring.at(index - 1)
            return (
                y1 > y !== y2 > y && x < ((x2 - x1) * (y - y1)) / (y2 - y1) + x1
            )
        })
        return crossings.length % 2 === 1
    }
}
