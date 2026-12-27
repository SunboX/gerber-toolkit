import assert from 'node:assert/strict'
import test from 'node:test'

import { GerberPcbSvgRenderer } from '../src/legacy-renderers.mjs'
import { PcbScene3dBuilder } from '../src/legacy-scene3d.mjs'
import { Parser } from '../src/parser.mjs'
import { GerberFiles } from './helpers/GerberFiles.mjs'
import { GerberOutlines } from './helpers/GerberOutlines.mjs'

const { circle, file, loose, pads, polygon, rectangle, rounded, turned } =
    GerberOutlines

const MM = 0.0254
/** Statement in files of older formats. */
const COMMENT = 'G04 #@! TF.FileFunction,Profile,NP*'
/** Edges of most of the invented boards, and what lies on them. */
const BOARD = rectangle(0, 0, 50, 40)
const PADS = pads([[0, 0, 50, 40]], [[9, 9, 8, 8]])

/**
 * Returns the same random numbers for the same start.
 * @param {number} seed Start.
 * @returns {() => number}
 */
function randomNumbers(seed) {
    let state = seed
    return () => {
        state = (state * 48271) % 2147483647
        return state / 2147483647
    }
}

/**
 * Returns the points along the segments of a scene. Arcs are followed by their
 * angles, as exported boards do it.
 * @param {object[]} segments Lines and arcs.
 * @returns {number[][]} Points in mil.
 */
function pointsOf(segments) {
    return segments.flatMap((segment) => {
        if (segment.type !== 'arc') return [[segment.x1, segment.y1]]
        const { cx, cy, radius, startAngle, sweepAngle } = segment
        return Array.from({ length: 48 }, (_, index) => {
            const angle =
                ((startAngle + (sweepAngle * index) / 48) * Math.PI) / 180
            return [
                cx + radius * Math.cos(angle),
                cy + radius * Math.sin(angle)
            ]
        })
    })
}

/**
 * Returns the area that points enclose.
 * @param {number[][]} points Points in mil.
 * @returns {number} Square millimeters.
 */
function areaOf(points) {
    const sum = points.reduce((total, [x, y], index) => {
        const [nextX, nextY] = points[(index + 1) % points.length]
        return total + x * nextY - nextX * y
    }, 0)
    return (Math.abs(sum) / 2) * MM * MM
}

/**
 * Describes the board of a scene in millimeters.
 * @param {string | string[]} outline Outline file, or several ones.
 * @param {string} [copper] Copper file.
 * @returns {{ width: number, height: number, segments: number, area: number, cutouts: number[] }}
 */
function boardOf(outline, copper = PADS) {
    const { board } = PcbScene3dBuilder.build(
        GerberFiles.board({
            ...Object.fromEntries(
                [outline].flat().map((text, index) => [`o${index}.gm1`, text])
            ),
            'top.gtl': copper
        })
    )
    const round = (value) => Math.round(value * 10) / 10
    return {
        width: round(board.widthMil * MM),
        height: round(board.heightMil * MM),
        segments: board.segments.length,
        area: round(areaOf(pointsOf(board.segments))),
        cutouts: board.cutouts
            .map(({ points }) => round(areaOf(points.map((p) => [p.x, p.y]))))
            .sort((left, right) => left - right)
    }
}

const SHAPES = {
    rectangle: [BOARD, 2000],
    'round corners': [rounded(50, 40, 8), 2000 - (4 - Math.PI) * 64],
    'L shape': [
        polygon([
            [0, 0],
            [50, 0],
            [50, 20],
            [20, 20],
            [20, 40],
            [0, 40]
        ]),
        1400
    ],
    'U shape': [
        polygon([
            [0, 0],
            [50, 0],
            [50, 40],
            [32, 40],
            [32, 18],
            [18, 18],
            [18, 40],
            [0, 40]
        ]),
        1692
    ],
    circle: [circle(25, 25, 25), 625 * Math.PI]
}

test('A board has the same edge in any order and direction of its strokes', () => {
    const random = randomNumbers(11)
    const inner = [...rectangle(3, 3, 5, 4), ...circle(8, 14, 3)]
    for (const [name, [strokes, area]] of Object.entries(SHAPES)) {
        const all = [...strokes, ...inner]
        const expected = boardOf(file(all))
        assert.ok(Math.abs(expected.area - area) < area / 500, name)
        assert.deepEqual(expected.cutouts, [20, 28.2], name)
        for (let round = 0; round < 12; round += 1) {
            for (const statement of [undefined, COMMENT]) {
                assert.deepEqual(
                    boardOf(file(loose(all, random), statement)),
                    expected,
                    `${name}, round ${round}`
                )
            }
        }
    }
})

test('Round corners follow their own way in exported boards', () => {
    const { board } = PcbScene3dBuilder.build(
        GerberFiles.board({ 'edge.gm1': file(rounded(50, 40, 8)) })
    )
    const arcs = board.segments.filter(({ type }) => type === 'arc')

    assert.equal(arcs.length, 4)
    for (const arc of arcs) {
        assert.ok(Math.abs(Math.abs(arc.sweepAngle) - 90) < 1e-6)
        for (const [angle, x, y] of [
            [arc.startAngle, arc.x1, arc.y1],
            [arc.startAngle + arc.sweepAngle, arc.x2, arc.y2],
            [arc.endAngle, arc.x2, arc.y2]
        ]) {
            const radians = (angle * Math.PI) / 180
            const right = arc.cx + arc.radius * Math.cos(radians)
            const up = arc.cy + arc.radius * Math.sin(radians)
            assert.ok(Math.hypot(right - x, up - y) < 1e-3)
        }
    }
})

test('Loose strokes cut a board only when their file states the profile', () => {
    const strokes = loose(
        [...BOARD, ...rectangle(10, 10, 6, 6)],
        randomNumbers(3)
    )
    assert.deepEqual(boardOf(file(strokes)).cutouts, [36])
    assert.deepEqual(boardOf(file(strokes, COMMENT)).cutouts, [36])

    // Where only the name tells that it is an outline, it can be a drawing.
    const { area, cutouts } = boardOf(file(strokes, ''))
    assert.equal(area, 2000)
    assert.deepEqual(cutouts, [])

    // CircuitJSON follows the same rule.
    const cutoutsOf = (statement) =>
        Parser.parse({
            fileName: 'edge.gm1',
            data: new TextEncoder().encode(file(strokes, statement))
        }).model.filter(({ type }) => type === 'pcb_cutout').length
    assert.deepEqual([undefined, COMMENT, ''].map(cutoutsOf), [1, 1, 0])
})

test('Layers tell whether their file states its function', () => {
    for (const [name, statement, expected] of [
        ['edge.gm1', '%TF.FileFunction,Profile,NP*%', true],
        ['edge.gm1', COMMENT, true],
        ['edge.gm1', '%TF.FileFunction,Other,Mechanical*%', undefined],
        ['edge.gm1', '', undefined]
    ]) {
        const layer = GerberFiles.layer(name, file(BOARD, statement))
        assert.equal(layer.role, 'board-outline')
        assert.equal(layer.isRoleStated, expected)
    }
})

test('Strokes that are drawn twice or lead nowhere do not open an edge', () => {
    const random = randomNumbers(7)
    const cases = {
        'every stroke twice': [...BOARD, ...BOARD.map(turned)],
        'strokes that lead nowhere': [
            ...BOARD,
            { from: [50, 40], to: [55, 45] },
            { from: [0, 0], to: [5, 5] },
            { from: [5, 5], to: [5, 9] }
        ],
        'line between two corners': [...BOARD, { from: [0, 0], to: [50, 40] }],
        'lines between two edges': [
            ...polygon([
                [0, 0],
                [25, 0],
                [50, 0],
                [50, 40],
                [25, 40],
                [0, 40]
            ]),
            { from: [25, 0], to: [25, 40] }
        ],
        'an edge in full and in pieces': [
            ...BOARD,
            { from: [0, 0], to: [20, 0] },
            { from: [20, 0], to: [50, 0] },
            { from: [50, 0], to: [50, 30] },
            { from: [50, 30], to: [50, 40] }
        ]
    }
    for (const [name, strokes] of Object.entries(cases)) {
        for (let round = 0; round < 8; round += 1) {
            const { area, cutouts } = boardOf(file(loose(strokes, random)))
            assert.equal(area, 2000, name)
            assert.deepEqual(cutouts, [], name)
        }
    }
})

test('A cutout that is drawn several times is cut once', () => {
    const cutout = [...rectangle(10, 10, 6, 6), ...circle(30, 20, 5)]
    const again = cutout.map(turned).reverse()
    const expected = [36, 78.4]

    assert.deepEqual(
        boardOf(file([...BOARD, ...cutout, ...again])).cutouts,
        expected
    )
    const outline = file([...BOARD, ...cutout])
    assert.deepEqual(boardOf([outline, outline]).cutouts, expected)
})

test('Loose strokes of other files stay out of a stated profile', () => {
    const random = randomNumbers(13)
    const drawing = [
        ...rectangle(-20, -20, 90, 80),
        ...rectangle(20, 10, 10, 10)
    ]
    const { width, height, area, cutouts } = boardOf([
        file(loose(BOARD, random)),
        file(loose(drawing, random), '')
    ])

    assert.deepEqual([width, height, area], [50, 40, 2000])
    assert.deepEqual(cutouts, [])
})

test('Loops that touch at a corner stay separate', () => {
    const corner = polygon([
        [0, 0],
        [6, 3],
        [3, 6]
    ])
    const cutouts = [...rectangle(9, 9, 4, 4), ...rectangle(13, 13, 4, 4)]
    const all = [...BOARD, ...corner, ...cutouts]
    const expected = {
        width: 50,
        height: 40,
        segments: 4,
        area: 2000,
        cutouts: [13.5, 16, 16]
    }

    assert.deepEqual(boardOf(file(all)), expected)
    const random = randomNumbers(5)
    for (let round = 0; round < 8; round += 1) {
        assert.deepEqual(boardOf(file(loose(all, random))), expected)
    }
})

test('An edge with a gap is closed with a straight line', () => {
    const [bottom, ...others] = BOARD
    const strokes = [
        { from: bottom.from, to: [25, 0] },
        { from: [27, 0], to: bottom.to },
        ...others,
        ...rectangle(10, 10, 6, 6)
    ]
    const random = randomNumbers(9)
    for (const list of [strokes, loose(strokes, random)]) {
        assert.deepEqual(boardOf(file(list)), {
            width: 50,
            height: 40,
            segments: 6,
            area: 2000,
            cutouts: [36]
        })
    }
})

test('A cutout in one go does not become the board', () => {
    const cutout = rectangle(10, 10, 6, 6)
    const edge = loose(BOARD, randomNumbers(2))
    for (const statement of [undefined, '']) {
        const { area, cutouts } = boardOf(file([...cutout, ...edge], statement))
        assert.equal(area, 2000)
        assert.deepEqual(cutouts, [36])

        // An edge without corners cannot be closed. The board fills its box.
        const sides = BOARD.map(({ from, to }) => ({
            from: from.map((value, axis) => value + (to[axis] - value) / 10),
            to: to.map((value, axis) => value + (from[axis] - value) / 10)
        }))
        const open = boardOf(file([...cutout, ...sides], statement))
        assert.equal(open.segments, 0)
        assert.equal(open.width, 50)
        assert.equal(open.height, 40)
    }
})

test('A drawing of loose strokes around a board does not become the board', () => {
    const frame = rectangle(-20, -20, 90, 80)
    const strokes = [...BOARD, frame[0], frame[2], frame[1], frame[3]]
    const { width, area, cutouts } = boardOf(file(strokes, ''))

    assert.equal(width, 50)
    assert.equal(area, 2000)
    assert.deepEqual(cutouts, [])
})

test('Several boards of loose strokes share one body', () => {
    const boxes = [
        [0, 0, 20, 20],
        [30, 0, 20, 20]
    ]
    const strokes = [
        ...boxes.flatMap((box) => rectangle(...box)),
        ...rectangle(9, 9, 4, 4),
        ...rectangle(39, 9, 4, 4)
    ]
    const board = boardOf(
        file(loose(strokes, randomNumbers(4))),
        pads(boxes, [
            [9, 9, 4, 4],
            [39, 9, 4, 4]
        ])
    )

    assert.equal(board.width, 50)
    assert.equal(board.height, 20)
    assert.equal(board.segments, 0)
    assert.deepEqual(board.cutouts, [16, 16])

    // Drawings beside the only board change nothing.
    const notes = [...BOARD, ...rectangle(60, 0, 60, 30)]
    assert.equal(boardOf(file(loose(notes, randomNumbers(8)), '')).width, 50)
})

test('Slots around a part of the board are cut, but not lines along its edge', () => {
    const slot = polygon([
        [5, 5],
        [45, 5],
        [45, 7],
        [7, 7],
        [7, 33],
        [45, 33],
        [45, 35],
        [5, 35]
    ])
    assert.deepEqual(boardOf(file([...BOARD, ...slot])).cutouts, [212])
    const line = rectangle(1, 1, 48, 38)
    assert.deepEqual(boardOf(file([...BOARD, ...line])).cutouts, [])
})

test('Large windows are cut when the file states the profile', () => {
    const random = randomNumbers(6)
    const frame = [...BOARD, ...rectangle(4, 4, 42, 32)]
    const copper = pads([[0, 0, 50, 40]], [[4, 4, 42, 32]])
    for (const statement of [undefined, COMMENT]) {
        for (const strokes of [frame, loose(frame, random)]) {
            const { cutouts } = boardOf(file(strokes, statement), copper)
            assert.deepEqual(cutouts, [1344])
        }
    }
    const ring = [...circle(25, 25, 25), ...circle(25, 25, 20)]
    const [cutout] = boardOf(file(ring), pads([[2, 24, 3, 3]])).cutouts
    assert.ok(Math.abs(cutout - 400 * Math.PI) < 5)

    // Other files can draw a part that lies on the board.
    assert.deepEqual(boardOf(file(frame, ''), copper).cutouts, [])
    // A line with shapes on both of its sides is no window.
    assert.deepEqual(boardOf(file(frame), PADS).cutouts, [])
})

test('Drawings fill a board of loose strokes with its color', () => {
    const fillOf = (strokes, copper = PADS, side = 'top') => {
        const markup = GerberPcbSvgRenderer.render(
            GerberFiles.board({ 'edge.gm1': file(strokes), 'top.gtl': copper }),
            { side }
        )
        return markup.match(/class="gerber-board-fill[^>]*? d="([^"]*)"/u)?.[1]
    }
    const [bottom, right, top, left] = BOARD

    assert.equal(fillOf(BOARD), 'M 0 0 L 50 0 L 50 40 L 0 40 L 0 0 Z')
    assert.equal(
        fillOf([bottom, turned(top), left, turned(right)]),
        fillOf(BOARD)
    )

    // A view of the other side does not show the copper beside the window.
    const frame = [...BOARD, ...rectangle(4, 4, 42, 32)]
    const copper = pads([[0, 0, 50, 40]], [[4, 4, 42, 32]])
    const [front, back] = ['top', 'bottom'].map((side) =>
        fillOf(frame, copper, side)
    )
    assert.equal(front, `${fillOf(BOARD)} M 4 4 L 46 4 L 46 36 L 4 36 L 4 4 Z`)
    assert.equal(back, front)
})
