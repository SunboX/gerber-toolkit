import assert from 'node:assert/strict'
import test from 'node:test'

import { GerberMaskOpeningClassifier } from '../src/core/gerber/GerberMaskOpeningClassifier.mjs'
import { GerberMaskOpeningIndex } from '../src/core/gerber/GerberMaskOpeningIndex.mjs'

/** A shape may stand out of its opening by this much. */
const TOLERANCE = 0.0127

/**
 * Creates repeatable random numbers from 0 to 1.
 * @param {number} seed Start value.
 * @returns {() => number}
 */
const createRandom = (seed) => () =>
    (seed = (seed * 48271) % 2147483647) / 2147483647

/**
 * Builds bounds around a center.
 * @param {number} x Center.
 * @param {number} y Center.
 * @param {number} width Width.
 * @param {number} [height] Height.
 * @returns {{ minX: number, minY: number, maxX: number, maxY: number }}
 */
const box = (x, y, width, height = width) => ({
    minX: x - width / 2,
    minY: y - height / 2,
    maxX: x + width / 2,
    maxY: y + height / 2
})

test('Mask openings are found where a check of all openings finds them', () => {
    const random = createRandom(11)
    const size = () => (random() < 0.1 ? 30 * random() : 0.1 + 2 * random())
    const place = () => 60 * (random() - 0.4)
    const found = { true: 0, false: 0 }

    for (let round = 0; round < 40; round += 1) {
        const openings = [
            ...Array.from({ length: 150 }, () =>
                box(place(), place(), size(), size())
            ),
            // Damaged files can hold openings without a place or a size.
            box(NaN, 0, 1),
            box(1e30, 1e30, 1),
            box(Infinity, 0, 1),
            box(0, 0, -2 * TOLERANCE)
        ]
        const index = new GerberMaskOpeningIndex(openings)
        const shapes = openings.flatMap(({ minX, minY, maxX, maxY }) => [
            box(place(), place(), size() / 2, size() / 2),
            // Shapes that touch the limit of an opening from both sides.
            ...[TOLERANCE - 1e-9, TOLERANCE + 1e-9].map((edge) => ({
                minX: minX - edge,
                minY,
                maxX,
                maxY: maxY + edge
            }))
        ])

        for (const shape of shapes) {
            const expected = openings.some(
                (opening) =>
                    shape.minX >= opening.minX - TOLERANCE &&
                    shape.minY >= opening.minY - TOLERANCE &&
                    shape.maxX <= opening.maxX + TOLERANCE &&
                    shape.maxY <= opening.maxY + TOLERANCE
            )
            assert.equal(index.holds(shape), expected)
            found[expected] += 1
        }
    }

    assert.ok(found.true > 5000 && found.false > 5000)
})

test('Mask openings elsewhere on the board are not looked at', () => {
    let reads = 0
    const openings = []
    for (let x = 0; x < 100; x += 1) {
        for (let y = 0; y < 100; y += 1) {
            const { minX, ...rest } = box(2 * x, 2 * y, 1)
            openings.push({
                ...rest,
                get minX() {
                    reads += 1
                    return minX
                }
            })
        }
    }
    // One opening covers the whole board, but only just misses the shapes.
    const index = new GerberMaskOpeningIndex([
        ...openings,
        box(99, 99, 198.5, 0.5)
    ])

    reads = 0
    for (let x = 0; x < 100; x += 1) {
        for (let y = 0; y < 100; y += 1) {
            assert.equal(index.holds(box(2 * x, 2 * y, 0.8)), true)
            assert.equal(index.holds(box(2 * x + 1, 2 * y + 1, 0.8)), false)
        }
    }

    assert.ok(reads < 5 * 20000, `${reads} openings for 20000 shapes`)
})

test('Mask openings are looked up for the copper that is drawn', () => {
    const pad = () => ({
        type: 'flash',
        shape: 'circle',
        x: 3,
        y: 4,
        diameter: 1
    })
    const layer = (role, side) => ({ role, side, primitives: [pad()] })
    const [top, bottom, mask] = [
        layer('top-copper', 'top'),
        layer('bottom-copper', 'bottom'),
        layer('top-soldermask', 'top')
    ]
    const layers = [top, bottom, mask]
    const isOpen = (drawn, { primitives }) =>
        GerberMaskOpeningClassifier.build(
            layers,
            drawn
        ).solderMaskOpeningPrimitives.has(primitives[0])

    assert.equal(isOpen(undefined, top), true)
    assert.equal(isOpen(undefined, bottom), false)
    assert.equal(isOpen([top], top), true)
    assert.equal(isOpen([mask], top), false)
    assert.deepEqual(
        [...GerberMaskOpeningClassifier.build(layers, []).solderMaskSides],
        ['top']
    )
})
