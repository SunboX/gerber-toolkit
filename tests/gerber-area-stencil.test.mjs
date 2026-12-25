import assert from 'node:assert/strict'
import test from 'node:test'

import { GerberAreaOperation } from '../src/core/area/GerberAreaOperation.mjs'
import { GerberAreaStencil } from '../src/core/area/GerberAreaStencil.mjs'
import { AreaSamples } from './helpers/AreaSamples.mjs'

const { rectangle, circle, area, random } = AreaSamples

/**
 * Returns by how much two images differ.
 * @param {number[][][][]} image Image.
 * @param {number[][][][]} other Other image.
 * @returns {number} Area that only one of them covers.
 */
function difference(image, other) {
    return (
        area(GerberAreaOperation.difference(image, other)) +
        area(GerberAreaOperation.difference(other, image))
    )
}

test('an image is split into the parts inside and outside of openings', () => {
    const stencil = new GerberAreaStencil([
        ...rectangle(1, 0, 2, 9),
        ...rectangle(4, 0, 5, 9)
    ])
    const { inside, outside } = stencil.split(rectangle(0, 3, 5, 4))

    assert.deepEqual(inside, [
        ...rectangle(1, 3, 2, 4),
        ...rectangle(4, 3, 5, 4)
    ])
    assert.deepEqual(outside, [
        ...rectangle(0, 3, 1, 4),
        ...rectangle(2, 3, 4, 4)
    ])
})

test('an image on one side of all openings is returned as it is', () => {
    const openings = GerberAreaOperation.difference(
        rectangle(0, 0, 40, 40),
        rectangle(10, 10, 20, 20)
    )
    const stencil = new GerberAreaStencil(openings)
    const covered = circle(5, 5, 1)
    const inHole = circle(15, 15, 1)
    const beside = circle(60, 5, 1)

    assert.equal(stencil.split(covered).inside, covered)
    assert.deepEqual(stencil.split(covered).outside, [])
    for (const image of [inHole, beside]) {
        assert.equal(stencil.split(image).outside, image)
        assert.deepEqual(stencil.split(image).inside, [])
    }
    assert.deepEqual(stencil.split([]), { inside: [], outside: [] })
    assert.equal(new GerberAreaStencil([]).split(beside).outside, beside)
})

test('a divided stencil gives the same parts as all openings at once', () => {
    const pick = random(5)
    // One opening with thousands of corners and many small ones in rows.
    const wave = Array.from({ length: 4000 }, (_, index) => {
        const angle = (index / 4000) * Math.PI * 2
        const radius = 14 + Math.sin(angle * 90)
        return [20 + radius * Math.cos(angle), 20 + radius * Math.sin(angle)]
    })
    const openings = GerberAreaOperation.union([
        [[[...wave, wave[0]]]],
        ...Array.from({ length: 400 }, (_, index) =>
            rectangle(
                (index % 20) * 2,
                Math.floor(index / 20) * 2,
                (index % 20) * 2 + 1,
                Math.floor(index / 20) * 2 + 0.6
            )
        )
    ])
    const stencil = new GerberAreaStencil(openings)

    for (let round = 0; round < 60; round += 1) {
        const x = pick(-1000, 41_000) / 1000
        const y = pick(-1000, 41_000) / 1000
        const size = pick(20, 6000) / 1000
        const image = pick(0, 1)
            ? circle(x, y, size)
            : rectangle(x, y, x + size, y + 0.2)
        const { inside, outside } = stencil.split(image)

        // Rounding moves a border by less than a millionth of a millimeter.
        assert.ok(
            difference(
                inside,
                GerberAreaOperation.intersection(image, openings)
            ) < 1e-4
        )
        assert.ok(
            difference(
                outside,
                GerberAreaOperation.difference(image, openings)
            ) < 1e-4
        )
    }
})

test('several stencils and single openings split an image together', () => {
    const image = rectangle(0, 0, 10, 4)
    const left = new GerberAreaStencil(rectangle(1, -1, 3, 5))
    const right = new GerberAreaStencil([
        ...circle(8, 2, 1),
        ...rectangle(20, 0, 24, 4)
    ])
    const single = [...rectangle(2, 1, 5, 2), ...circle(8.5, 2, 1)]
    const { inside, outside } = GerberAreaStencil.splitBy(
        image,
        [left, right],
        single
    )
    const openings = [...rectangle(1, -1, 3, 5), ...circle(8, 2, 1), ...single]

    assert.ok(
        difference(inside, GerberAreaOperation.intersection(image, openings)) <
            1e-6
    )
    assert.ok(
        difference(outside, GerberAreaOperation.difference(image, openings)) <
            1e-6
    )

    // One stencil over the whole image is enough.
    const covered = GerberAreaStencil.splitBy(
        circle(2, 2, 0.5),
        [right, left],
        single
    )
    assert.deepEqual(covered, { inside: circle(2, 2, 0.5), outside: [] })
    const apart = circle(40, 2, 1)
    assert.equal(GerberAreaStencil.splitBy(apart, [left, right]).outside, apart)
    assert.deepEqual(GerberAreaStencil.splitBy([], [left], single), {
        inside: [],
        outside: []
    })
})
