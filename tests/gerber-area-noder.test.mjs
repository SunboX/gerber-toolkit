import assert from 'node:assert/strict'
import test from 'node:test'

import { GerberAreaEdges } from '../src/core/area/GerberAreaEdges.mjs'
import { GerberAreaNoder } from '../src/core/area/GerberAreaNoder.mjs'
import { AreaSamples } from './helpers/AreaSamples.mjs'
import { PlainNoder } from './helpers/PlainNoder.mjs'

/**
 * Adds up the windings of pieces in the same place. Only their sum counts for
 * an area, so equal edges may be split as one.
 * @param {string[]} pieces Pieces with their winding.
 * @returns {string[]} Sorted places with their winding.
 */
function sum(pieces) {
    const windings = new Map()
    for (const piece of pieces) {
        const [place, winding] = piece.split(':')
        windings.set(place, (windings.get(place) ?? 0) + Number(winding))
    }
    return [...windings].map((entry) => entry.join(':')).sort()
}

/**
 * Splits edges with the area computation.
 * @param {number[][]} drawn Edges as start X, start Y, end X, end Y.
 * @returns {{ pieces: string[], pointCount: number }} Sorted pieces and number of points.
 */
function split(drawn) {
    const edges = new GerberAreaEdges()
    for (const edge of drawn) edges.add(...edge, 1, 0)
    const { count, from, pointCount, subject, to, x, y } =
        GerberAreaNoder.split(edges)
    const pieces = Array.from({ length: count }, (_, index) => {
        const start = `${x[from[index]]},${y[from[index]]}`
        const end = `${x[to[index]]},${y[to[index]]}`
        return `${start}>${end}:${subject[index]}`
    })
    return { pieces: sum(pieces), pointCount }
}

/**
 * Connects points to a closed path.
 * @param {number[][]} points Points.
 * @returns {number[][]} Edges.
 */
function path(points) {
    return points.map((point, index) => [
        ...point,
        ...points[(index + 1) % points.length]
    ])
}

const SHAPES = {
    'edges in all directions': (pick) => {
        const size = pick(3, 40)
        return Array.from({ length: pick(2, 60) }, () =>
            Array.from({ length: 4 }, () => pick(0, size))
        )
    },
    'many short edges': (pick) => {
        const size = pick(5, 400)
        const reach = pick(1, 12)
        return Array.from({ length: pick(30, 90) }, () => {
            const x = pick(0, size)
            const y = pick(0, size)
            return [x, y, x + pick(-reach, reach), y + pick(-reach, reach)]
        })
    },
    'edges that nearly lie on each other': (pick) => {
        const length = 10 ** pick(1, 9)
        const isUpright = pick(0, 1) === 1
        return Array.from({ length: pick(2, 40) }, () => {
            const start = [pick(-3, 3), pick(-3, 3)]
            const end = [length + pick(-3, 3), pick(-3, 3)]
            return isUpright
                ? [...start.toReversed(), ...end.toReversed()]
                : [...start, ...end]
        })
    },
    'edges that are drawn many times': (pick) => {
        const size = pick(3, 60)
        const edges = Array.from({ length: pick(1, 12) }, () =>
            Array.from({ length: 4 }, () => pick(0, size))
        )
        return Array.from({ length: pick(65, 120) }, () => {
            const [ax, ay, bx, by] = edges[pick(0, edges.length - 1)]
            return pick(0, 2) ? [ax, ay, bx, by] : [bx, by, ax, ay]
        })
    },
    'edges that all cross each other': (pick) => {
        const radius = 10 ** pick(1, 6)
        const middle = pick(0, 3)
        return Array.from({ length: pick(30, 70) }, (_, index) => {
            const angle = index * 0.09 + pick(0, 9) / 1000
            const x = Math.round(radius * Math.cos(angle))
            const y = Math.round(radius * Math.sin(angle))
            return [-x + pick(0, middle), -y, x, y + pick(0, middle)]
        })
    },
    'edges across a whole board': (pick) => {
        const size = 10 ** pick(2, 9)
        return Array.from({ length: pick(25, 50) }, () =>
            Array.from({ length: 4 }, () => pick(-size, size))
        )
    },
    'circles with many corners': (pick) => {
        const radius = 10 ** pick(1, 7)
        const corners = pick(12, 60)
        return Array.from({ length: pick(1, 3) }, (_, ring) =>
            path(
                Array.from({ length: corners }, (_, index) => {
                    const angle = (index / corners) * Math.PI * 2
                    return [
                        Math.round(ring * 2 + radius * Math.cos(angle)),
                        Math.round(radius * Math.sin(angle))
                    ]
                })
            )
        ).flat()
    }
}

for (const [name, shape] of Object.entries(SHAPES)) {
    test(`${name} are split where a plain comparison splits them`, () => {
        const pick = AreaSamples.random(name.length)
        for (let round = 0; round < 40; round += 1) {
            // The origin lies anywhere inside or beside the edges.
            const moveX = pick(-20, 4)
            const moveY = pick(-20, 4)
            const drawn = shape(pick).map(([ax, ay, bx, by]) => [
                ax + moveX,
                ay + moveY,
                bx + moveX,
                by + moveY
            ])
            const { pieces } = split(drawn)

            assert.deepEqual(pieces, sum(PlainNoder.split(drawn)))
        }
    })
}

test('a repeated edge is split as one along its whole length', () => {
    // Many edges meet at its start, but only few others along the way.
    const pick = AreaSamples.random(8)
    const repeat = (count, edge) => Array.from({ length: count }, () => edge)
    const drawn = [
        ...repeat(40, [0, 0, 60000, 7]),
        ...repeat(30, [0, 0, 5, 40]),
        ...repeat(30, [5, 40, 9, -30]),
        ...Array.from({ length: 300 }, (_, index) => {
            const x = 200 * index + pick(0, 90)
            return [x, pick(-60, 60), x + pick(1, 90), pick(-60, 60)]
        })
    ]
    const { pieces, pointCount } = split(drawn)

    assert.deepEqual(pieces, sum(PlainNoder.split(drawn)))
    assert.equal(
        pointCount,
        new Set(pieces.flatMap((piece) => piece.split(':')[0].split('>'))).size
    )
})

test('an empty corner around the origin adds no point', () => {
    // A path whose lower left part holds the origin, but no corner of it.
    const drawn = path([
        [8, -14],
        [11, -14],
        [11, -11],
        [11, -9],
        [8, -9],
        [9, -9],
        [9, -7],
        [6, -7],
        [6, -4],
        [5, -4],
        [2, -4],
        [2, -3],
        [2, 0],
        [0, 0],
        [0, 3],
        [2, 3],
        [2, 0],
        [0, 0],
        [0, 2],
        [0, 4],
        [2, 4],
        [2, 1],
        [0, 1],
        [11, -17],
        [11, -15],
        [8, -15],
        [8, -17]
    ])
    const { pieces, pointCount } = split(drawn)

    assert.deepEqual(pieces, sum(PlainNoder.split(drawn)))
    assert.equal(pointCount, 30)
})

test('every split edge ends in a point that exists once', () => {
    const pick = AreaSamples.random(3)
    const edges = new GerberAreaEdges()
    for (let index = 0; index < 400; index += 1) {
        const x = pick(0, 3000)
        const y = pick(0, 3000)
        edges.add(x, y, x + pick(-90, 90), y + pick(-90, 90), 1, 0)
    }
    const mesh = GerberAreaNoder.split(edges)
    const points = new Set()
    for (let point = 0; point < mesh.pointCount; point += 1) {
        points.add(`${mesh.x[point]},${mesh.y[point]}`)
    }

    assert.equal(points.size, mesh.pointCount)
    for (let edge = 0; edge < mesh.count; edge += 1) {
        assert.ok(mesh.from[edge] < mesh.pointCount)
        assert.ok(mesh.to[edge] < mesh.pointCount)
        assert.notEqual(mesh.from[edge], mesh.to[edge])
    }
})
