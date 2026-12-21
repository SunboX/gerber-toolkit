import assert from 'node:assert/strict'
import test from 'node:test'

import { GerberAreaCanvas } from '../src/core/area/GerberAreaCanvas.mjs'
import { GerberAreaOperation } from '../src/core/area/GerberAreaOperation.mjs'
import { GerberAreaRings } from '../src/core/area/GerberAreaRings.mjs'
import { AreaSamples } from './helpers/AreaSamples.mjs'

const { rectangle, circle, area, covers, places, random, ringArea } =
    AreaSamples

/**
 * Checks that every ring is closed, visits no point twice, and runs in its
 * direction: outlines counterclockwise, holes clockwise.
 * @param {number[][][][]} image Computed image.
 * @returns {void}
 */
function assertRings(image) {
    for (const polygon of image) {
        polygon.forEach((ring, index) => {
            assert.ok(ring.length >= 4)
            assert.deepEqual(ring[0], ring.at(-1))
            assert.equal(
                new Set(ring.slice(1).map(String)).size,
                ring.length - 1
            )
            assert.equal(ringArea(ring) > 0, index === 0)
        })
    }
}

/**
 * Creates some random shapes on a small board: round and rectangular pads,
 * rings, and paths that cross themselves.
 * @param {(low: number, high: number) => number} pick Random numbers.
 * @returns {number[][][][]} Image.
 */
function randomImage(pick) {
    return Array.from({ length: pick(1, 12) }, () => {
        const x = pick(0, 8000) / 1000
        const y = pick(0, 8000) / 1000
        const size = pick(50, 2500) / 1000
        const kind = pick(0, 3)
        if (kind === 0) return circle(x, y, size)[0]
        if (kind === 1) return rectangle(x, y, x + size, y + 1)[0]
        if (kind === 2) {
            const [[hole]] = circle(x, y, size / 2)
            return [circle(x, y, size)[0][0], hole.toReversed()]
        }
        const path = Array.from({ length: pick(3, 9) }, () => [
            pick(0, 8000) / 1000,
            pick(0, 8000) / 1000
        ])
        return [[...path, path[0]]]
    })
}

test('images are joined, cut, and intersected exactly', () => {
    const image = rectangle(0, 0, 3, 2)
    const other = rectangle(1, 1, 5, 4)

    assert.deepEqual(GerberAreaOperation.union([image, other]), [
        [
            [
                [0, 0],
                [3, 0],
                [3, 1],
                [5, 1],
                [5, 4],
                [1, 4],
                [1, 2],
                [0, 2],
                [0, 0]
            ]
        ]
    ])
    assert.deepEqual(GerberAreaOperation.difference(image, other), [
        [
            [
                [0, 0],
                [3, 0],
                [3, 1],
                [1, 1],
                [1, 2],
                [0, 2],
                [0, 0]
            ]
        ]
    ])
    assert.deepEqual(
        GerberAreaOperation.intersection(image, other),
        rectangle(1, 1, 3, 2)
    )
})

test('images without a common place stay as they are', () => {
    const image = rectangle(0, 0, 1, 1)
    const other = rectangle(3, 0, 4, 1)

    assert.deepEqual(GerberAreaOperation.union([image, other]), [
        ...image,
        ...other
    ])
    assert.deepEqual(GerberAreaOperation.difference(image, other), image)
    assert.deepEqual(GerberAreaOperation.intersection(image, other), [])
    assert.deepEqual(GerberAreaOperation.union([]), [])
    assert.deepEqual(GerberAreaOperation.union([[], image]), image)
})

test('an area inside a hole is a polygon of its own', () => {
    const frame = GerberAreaOperation.difference(
        rectangle(0, 0, 9, 9),
        rectangle(1, 1, 8, 8)
    )
    const image = GerberAreaOperation.union([frame, rectangle(3, 3, 6, 6)])

    assert.deepEqual(image, [
        [
            rectangle(0, 0, 9, 9)[0][0],
            [
                [1, 1],
                [1, 8],
                [8, 8],
                [8, 1],
                [1, 1]
            ]
        ],
        rectangle(3, 3, 6, 6)[0]
    ])
})

test('the drawing direction and a missing last point do not matter', () => {
    const [[ring]] = rectangle(0, 0, 2, 1)
    const expected = rectangle(0, 0, 2, 1)

    assert.deepEqual(
        GerberAreaOperation.union([[[ring.toReversed()]]]),
        expected
    )
    assert.deepEqual(
        GerberAreaOperation.union([[[ring.slice(0, -1)]]]),
        expected
    )
    assert.deepEqual(
        GerberAreaOperation.difference(expected, [[ring.toReversed()]]),
        []
    )
})

test('a path that crosses itself covers every place it runs around', () => {
    // A star drawn in one line. Its middle is run around twice.
    const corners = Array.from({ length: 6 }, (_, index) => {
        const angle = Math.PI / 2 + (index * 4 * Math.PI) / 5
        return [5 * Math.cos(angle), 5 * Math.sin(angle)]
    })
    const image = GerberAreaOperation.union([[[corners]]])

    assert.equal(image.length, 1)
    assert.equal(image[0].length, 1)
    assert.equal(image[0][0].length, 11)
    assertRings(image)
    assert.equal(covers(image, 0.1, 0.1), true)
})

test('areas that only touch in a point keep separate rings', () => {
    const corners = GerberAreaOperation.union([
        rectangle(0, 0, 1, 1),
        rectangle(1, 1, 2, 2)
    ])
    assert.deepEqual(corners, [
        ...rectangle(0, 0, 1, 1),
        ...rectangle(1, 1, 2, 2)
    ])

    const holes = GerberAreaOperation.difference(rectangle(0, 0, 4, 4), [
        ...rectangle(0, 1, 1, 2),
        ...rectangle(1, 2, 2, 3),
        ...rectangle(2, 1, 3, 2)
    ])
    assertRings(holes)
    assert.equal(area(holes), 13)
})

test('places are rounded to a millionth of a millimeter', () => {
    assert.deepEqual(
        GerberAreaOperation.union([
            rectangle(0.1234564, -0.0000004, 1.9999996, 0.5000004)
        ]),
        rectangle(0.123456, 0, 2, 0.5)
    )
    // Nothing is left of an area below that size.
    assert.deepEqual(
        GerberAreaOperation.union([rectangle(1, 1, 1.0000002, 2)]),
        []
    )
})

test('edges that nearly lie on each other give a valid drawing', () => {
    const pick = random(7)
    for (let round = 0; round < 60; round += 1) {
        const length = 10 ** pick(0, 4)
        const image = Array.from({ length: pick(3, 12) }, () => {
            const near = () => pick(-3, 3) / 1_000_000
            const ring = [
                [near(), near()],
                [length + near(), near()],
                [length + near(), 1 + near()],
                [near(), 1 + near()]
            ]
            return [[...ring, ring[0]]]
        })
        const joined = GerberAreaOperation.union([image])

        assertRings(joined)
        assert.ok(Math.abs(area(joined) - length) < length * 1e-5 + 1e-5)
        assert.ok(covers(joined, length / 2, 0.5))
    }
})

test('random images match the places their shapes cover', () => {
    const pick = random(11)
    for (let round = 0; round < 12; round += 1) {
        const image = randomImage(pick)
        const other = randomImage(pick)
        const results = [
            [GerberAreaOperation.union([image, other]), (a, b) => a || b],
            [GerberAreaOperation.difference(image, other), (a, b) => a && !b],
            [GerberAreaOperation.intersection(image, other), (a, b) => a && b]
        ]
        for (const [result, rule] of results) assertRings(result)
        for (const [x, y] of places([image, other], 24)) {
            const inImage = covers(image, x, y)
            const inOther = covers(other, x, y)
            for (const [result, rule] of results) {
                assert.equal(covers(result, x, y), rule(inImage, inOther))
            }
        }
    }
})

test('a large batch of separate areas keeps every one of them', () => {
    const images = Array.from({ length: 3000 }, (_, index) =>
        rectangle(index * 2, 0, index * 2 + 1, 1)
    )
    const image = GerberAreaOperation.union(images)

    assert.equal(image.length, images.length)
    assert.equal(area(image), images.length)
})

test('malformed geometry is reported instead of being dropped', () => {
    const malformed = /Input geometry is not a valid Polygon or MultiPolygon/u
    const images = Array.from({ length: 5 }, (_, index) =>
        rectangle(index, 0, index + 0.5, 1)
    )

    for (const image of [
        [[]],
        [[[]]],
        [
            [
                [
                    [0, 0],
                    [Number.NaN, 0],
                    [1, 1]
                ]
            ]
        ],
        [
            [
                [
                    ['0', 0],
                    [1, 0],
                    [1, 1]
                ]
            ]
        ]
    ]) {
        assert.throws(
            () => GerberAreaOperation.union([...images, image]),
            malformed
        )
    }
})

test('a border that is not closed is reported instead of followed forever', () => {
    const broken = {
        count: 2,
        border: [1, 1],
        next: [1, 1],
        lower: [-1, -1],
        from: [0, 1],
        to: [1, 2],
        x: [0, 1, 2],
        y: [0, 0, 0]
    }

    assert.throws(() => GerberAreaRings.polygons(broken, 1), /not closed/u)
})

test('a canvas keeps the order of dark and clear exposures', () => {
    const canvas = new GerberAreaCanvas()
    // Nothing is there to erase yet.
    canvas.expose(rectangle(0, 0, 9, 9), true)
    canvas.expose(rectangle(0, 0, 6, 6), false)
    canvas.expose(rectangle(1, 1, 5, 5), true)
    canvas.expose(rectangle(2, 2, 4, 4), false)
    canvas.expose([], false)
    canvas.expose(rectangle(3, 3, 9, 9), true)

    const steps = GerberAreaOperation.difference(
        GerberAreaOperation.union([
            GerberAreaOperation.difference(
                rectangle(0, 0, 6, 6),
                rectangle(1, 1, 5, 5)
            ),
            rectangle(2, 2, 4, 4)
        ]),
        rectangle(3, 3, 9, 9)
    )
    assert.deepEqual(canvas.image(), steps)
    assert.equal(area(steps), 36 - 16 + 4 - (9 - 4) - 1)
    assert.deepEqual(new GerberAreaCanvas().image(), [])
})
