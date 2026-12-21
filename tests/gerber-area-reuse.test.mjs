import assert from 'node:assert/strict'
import test from 'node:test'

import { GerberAreaCanvas } from '../src/core/area/GerberAreaCanvas.mjs'
import { GerberAreaCorners } from '../src/core/area/GerberAreaCorners.mjs'
import { GerberAreaEdges } from '../src/core/area/GerberAreaEdges.mjs'
import { GerberAreaMemory } from '../src/core/area/GerberAreaMemory.mjs'
import { GerberAreaNoder } from '../src/core/area/GerberAreaNoder.mjs'
import { GerberAreaOperation } from '../src/core/area/GerberAreaOperation.mjs'
import { GerberAreaPoints } from '../src/core/area/GerberAreaPoints.mjs'
import { GerberAreaRing } from '../src/core/area/GerberAreaRing.mjs'
import { GerberAreaSweep } from '../src/core/area/GerberAreaSweep.mjs'
import { AreaSamples } from './helpers/AreaSamples.mjs'

const { circle, covers, places, random, rectangle, ringArea } = AreaSamples

/**
 * Creates an image of overlapping round and rectangular shapes.
 * @param {(low: number, high: number) => number} pick Random numbers.
 * @param {number} count Number of shapes.
 * @returns {number[][][][]} Image.
 */
function shapes(pick, count) {
    return Array.from({ length: count }, () => {
        const x = pick(0, 9000) / 1000
        const y = pick(0, 9000) / 1000
        const size = pick(50, 1500) / 1000
        return pick(0, 1)
            ? circle(x, y, size)[0]
            : rectangle(x, y, x + size, y + size / 2)[0]
    })
}

/**
 * Lists the split edges with their coordinates.
 * @param {import('../src/core/area/GerberAreaMesh.mjs').GerberAreaMesh} mesh Split edges.
 * @returns {number[][]} Coordinates and windings in the order of the mesh.
 */
function pieces(mesh) {
    return Array.from({ length: mesh.count }, (_, edge) => [
        mesh.x[mesh.from[edge]],
        mesh.y[mesh.from[edge]],
        mesh.x[mesh.to[edge]],
        mesh.y[mesh.to[edge]],
        mesh.subject[edge],
        mesh.clip[edge]
    ])
}

test('lists that were used before do not change a result', () => {
    const images = Array.from({ length: 40 }, (_, seed) => {
        const pick = random(seed + 1)
        return [shapes(pick, pick(1, 60)), shapes(pick, pick(1, 20))]
    })
    const compute = ([image, cut]) => [
        GerberAreaOperation.union([image, cut]),
        GerberAreaOperation.difference(image, cut),
        GerberAreaOperation.intersection(image, cut)
    ]
    const fresh = images.map((pair) => {
        GerberAreaMemory.clear()
        return compute(pair)
    })

    assert.deepEqual(images.map(compute), fresh)
    // Small computations now get lists that large ones have filled.
    assert.deepEqual(images.toReversed().map(compute), fresh.toReversed())
})

test('a lent list is large enough and is lent again after its return', () => {
    GerberAreaMemory.clear()
    for (const size of [0, 1, 64, 65, 1000, 1024, 1025]) {
        assert.ok(GerberAreaMemory.take(Int32Array, size).length >= size)
    }
    const list = GerberAreaMemory.take(Int32Array, 100).fill(7)
    assert.notEqual(GerberAreaMemory.take(Int32Array, 100), list)
    GerberAreaMemory.give(list)
    assert.notEqual(GerberAreaMemory.take(Int32Array, 200), list)
    assert.notEqual(GerberAreaMemory.take(Float64Array, 100), list)
    const again = GerberAreaMemory.takeCleared(Int32Array, 100)
    assert.equal(again, list)
    assert.ok(again.subarray(0, 100).every((entry) => entry === 0))

    again.fill(5)
    const larger = GerberAreaMemory.grow(again, again.length + 1)
    assert.ok(larger.length > again.length)
    assert.ok(larger.subarray(0, again.length).every((entry) => entry === 5))
    GerberAreaMemory.clear()
    assert.notEqual(GerberAreaMemory.take(Int32Array, 100), again)
})

test('edges that keep clear of each other are only compared with new ones', () => {
    let settledRuns = 0
    for (let seed = 1; seed <= 30; seed += 1) {
        const pick = random(seed)
        const drawn = new GerberAreaEdges()
        // Separate squares: nothing has to be split.
        for (let index = 0; index < 150; index += 1) {
            const x = (index % 15) * 1000
            const y = Math.floor(index / 15) * 1000
            const size = pick(100, 900)
            drawn.add(x, y, x + size, y, 1, 0)
            drawn.add(x + size, y, x + size, y + size, 1, 0)
            drawn.add(x + size, y + size, x, y + size, 1, 0)
            drawn.add(x, y + size, x, y, 1, 0)
        }
        const sweep = new GerberAreaSweep(GerberAreaNoder.split(drawn)).mark(
            GerberAreaSweep.COVERED
        )
        const border = sweep.outline()
        assert.equal(border.settled, border.count)
        const plain = new GerberAreaEdges()
        plain.append(border, 0, 1, 0)
        assert.equal(plain.settled, 0)
        for (let index = 0; index < 40; index += 1) {
            const edge = [0, 1, 2, 3].map(() => pick(-500, 15500))
            border.add(...edge, 1, 0)
            plain.add(...edge, 1, 0)
        }
        const mesh = GerberAreaNoder.split(border)
        assert.deepEqual(pieces(mesh), pieces(GerberAreaNoder.split(plain)))
        if (!mesh.isUncut) settledRuns += 1
        const again = new GerberAreaSweep(mesh).mark(GerberAreaSweep.COVERED)
        // Edges that were split may have moved towards other ones.
        assert.equal(again.outline().settled, 0)
    }
    assert.equal(settledRuns, 30)
})

test('dark and clear exposures in turn give the image of single steps', () => {
    for (let seed = 1; seed <= 12; seed += 1) {
        const pick = random(seed)
        const canvas = new GerberAreaCanvas()
        const steps = Array.from({ length: 14 }, (_, index) => ({
            clear: index % 3 === 1,
            image: shapes(pick, pick(1, 5))
        }))
        for (const { clear, image } of steps) canvas.expose(image, clear)
        const result = canvas.image()
        for (const [x, y] of places([steps.map((s) => s.image).flat()], 40)) {
            const last = steps.findLast(({ image }) => covers(image, x, y))
            assert.equal(covers(result, x, y), Boolean(last && !last.clear))
        }
    }
})

test('an area is the same by its outline and as an image', () => {
    const pick = random(5)
    const byOutline = new GerberAreaCanvas()
    const byImage = new GerberAreaCanvas()
    const corners = new GerberAreaCorners()
    for (let index = 0; index < 120; index += 1) {
        const clear = index % 7 === 3
        corners.clear()
        // Some of these outlines cross themselves, some have too few corners.
        for (let left = pick(0, 90); left > 0; left -= 1) {
            corners.add(pick(0, 6000) / 1000, pick(0, 6000) / 1000)
        }
        corners.add(Number.NaN, 1)
        corners.add(1, Infinity)
        byOutline.exposeOutline(corners, clear)
        byImage.expose(corners.image(), clear)
    }

    assert.deepEqual(byOutline.image(), byImage.image())
})

test('points are sorted by X and Y in every column', () => {
    for (const reach of [0, 3, 2000, 5_000_000, 2 ** 33]) {
        const pick = random(reach + 1)
        const points = new GerberAreaPoints()
        const columns = []
        for (let column = 0; column < 6; column += 1) {
            columns.push(points.count)
            points.startGroup()
            for (let index = 0; index < 30 * column ** 2; index += 1) {
                const x = column * (reach + 1) + Math.round(pick(0, reach))
                points.number(x - 2 ** 20, pick(-40, 40))
            }
        }
        const known = Array.from({ length: points.count }, (_, point) => [
            points.x[point],
            points.y[point]
        ])
        const { rank, x, y } = points.sort(columns)
        const sorted = known.toSorted((a, b) => a[0] - b[0] || a[1] - b[1])

        assert.deepEqual(
            sorted.map((_, place) => [x[place], y[place]]),
            sorted
        )
        known.forEach(([pointX, pointY], point) => {
            assert.equal(x[rank[point]], pointX)
            assert.equal(y[rank[point]], pointY)
        })
    }
})

test('the direction of a convex ring is known at once', () => {
    const create = (points) => {
        const ring = new GerberAreaRing(2)
        for (const [x, y] of points) ring.add(x, y)
        ring.close()
        return ring
    }
    const pick = random(9)
    let convex = 0
    for (let index = 0; index < 4000; index += 1) {
        const points = Array.from({ length: pick(3, 6) }, () => [
            pick(0, 6),
            pick(0, 6)
        ])
        const ring = create(points)
        if (ring.size < 3) continue
        const direction = ring.convexDirection()
        if (!direction) continue
        convex += 1
        assert.equal(direction, ring.direction())
        assert.equal(direction, Math.sign(ringArea([...points, points[0]])))
    }
    assert.ok(convex > 200)

    const square = [
        [0, 0],
        [4, 0],
        [4, 4],
        [0, 4]
    ]
    assert.equal(create(square).convexDirection(), 1)
    assert.equal(create(square.toReversed()).convexDirection(), -1)
    // Twice around the same square, a notch, and a line there and back.
    assert.equal(create([...square, ...square]).convexDirection(), 0)
    assert.equal(create([...square, [2, 2]]).convexDirection(), 0)
    assert.equal(create([square[0], square[1], [2, 0]]).convexDirection(), 0)
})
