import assert from 'node:assert/strict'
import test from 'node:test'

import { PcbScene3dBuilder } from '../src/legacy-scene3d.mjs'
import { AreaSamples } from './helpers/AreaSamples.mjs'
import { GerberFiles } from './helpers/GerberFiles.mjs'

const { at, excellon, gerber } = GerberFiles

const MILS_PER_MM = 1000 / 25.4

/** Macro of a pin 1 mark: a triangle beside its origin. */
const TRIANGLE = '%AMMARK*4,1,3,0,0,0.6,0.3,0.6,-0.3,0,0,0*%'

/**
 * Writes a rectangular area.
 * @param {number} left Left side in millimeters.
 * @param {number} bottom Lower side.
 * @param {number} right Right side.
 * @param {number} top Upper side.
 * @returns {string[]} Drawing commands.
 */
const area = (left, bottom, right, top) => [
    'G36*',
    `${at(left, bottom)}D02*`,
    `${at(right, bottom)}D01*`,
    `${at(right, top)}D01*`,
    `${at(left, top)}D01*`,
    `${at(left, bottom)}D01*`,
    'G37*'
]

/**
 * Builds the scene of a board of 20 by 10 millimeters.
 * @param {Record<string, string>} files Files by name without the outline.
 * @returns {{ detail: object, imageOf: (item: object) => number[][][][], placeOf: (x: number, y: number) => number[] }} Details, and functions that return the image of an area and a place in the millimeters of the files.
 */
const sceneOf = (files) => {
    const { board, detail } = PcbScene3dBuilder.build(
        GerberFiles.board({
            'sample-Edge_Cuts.gbr': gerber('Profile,NP', [
                '%ADD10C,0.100*%',
                'D10*',
                `${at(0, 0)}D02*`,
                `${at(20, 0)}D01*`,
                `${at(20, 10)}D01*`,
                `${at(0, 10)}D01*`,
                `${at(0, 0)}D01*`
            ]),
            ...files
        })
    )
    const placeOf = (x, y) =>
        [x, 2 * board.centerY - y].map((value) =>
            Number((value / MILS_PER_MM).toFixed(3))
        )
    const loopOf = (points) => points.map(({ x, y }) => placeOf(x, y))
    return {
        detail,
        placeOf,
        imageOf: ({ points, holes = [] }) => [[points, ...holes].map(loopOf)]
    }
}

/**
 * Builds a scene from the commands of its top copper.
 * @param {string[]} commands Copper commands.
 * @param {Record<string, string>} [files] Other files.
 * @returns {ReturnType<typeof sceneOf>}
 */
const sceneOfTop = (commands, files = {}) =>
    sceneOf({
        'sample-F_Cu.gbr': gerber('Copper,L1,Top', commands),
        ...files
    })

/**
 * Returns the area of an image. Loops may run in any direction.
 * @param {number[][][][]} image Polygons with their holes.
 * @returns {number} Area in square millimeters.
 */
const sizeOf = (image) =>
    image.reduce(
        (sum, [outline, ...holes]) =>
            sum +
            holes.reduce(
                (rest, hole) => rest - Math.abs(AreaSamples.ringArea(hole)),
                Math.abs(AreaSamples.ringArea(outline))
            ),
        0
    )

/**
 * Checks that a number is about another one.
 * @param {number} value Number.
 * @param {number} expected Expected number.
 * @param {number} [tolerance] Largest difference.
 * @returns {void}
 */
const assertAbout = (value, expected, tolerance = 0.005) =>
    assert.ok(Math.abs(value - expected) <= tolerance, `${value} ${expected}`)

test('Clear circles, lines, and arcs cut copper and are no copper', () => {
    const { detail, imageOf } = sceneOfTop([
        '%ADD10C,1.000*%',
        '%ADD11C,0.400*%',
        ...area(1, 1, 9, 5),
        '%LPC*%',
        'D10*',
        `${at(2.5, 3)}D03*`,
        'D11*',
        // Across the whole area.
        `${at(5, 0)}D02*`,
        `${at(5, 6)}D01*`,
        // Half a circle that ends inside.
        `${at(6, 3)}D02*`,
        'G02*',
        `${at(8, 3)}I1000J0D01*`
    ])
    const [left, right, ...others] = detail.polygons

    assert.deepEqual(others, [])
    assert.deepEqual([detail.tracks, detail.arcs, detail.pads], [[], [], []])
    assertAbout(sizeOf(imageOf(left)), 3.8 * 4 - Math.PI / 4)
    assertAbout(
        sizeOf(imageOf(right)),
        3.8 * 4 - Math.PI * 0.4 - Math.PI * 0.04
    )
    for (const [x, y, isCopper] of [
        [1.5, 3, true],
        [2.5, 3, false],
        [5, 3, false],
        [7, 4, false],
        [7, 3, true]
    ]) {
        assert.equal(
            [left, right].some((item) =>
                AreaSamples.covers(imageOf(item), x, y)
            ),
            isCopper,
            `${x} ${y}`
        )
    }
})

test('A pad keeps what clear shapes leave of it', () => {
    const { detail, placeOf } = sceneOfTop(
        [
            '%ADD10C,2.000*%',
            '%ADD11C,0.600*%',
            '%ADD12R,2.000X1.000*%',
            'D10*',
            `${at(3, 5)}D03*`,
            'D12*',
            `${at(8, 5)}D03*`,
            `${at(13, 5)}D03*`,
            '%LPC*%',
            'D11*',
            `${at(3, 5)}D03*`,
            // The right quarter of a pad and all of another one.
            ...area(8.5, 4, 10, 6),
            ...area(11, 4, 15, 6)
        ],
        {
            'sample-PTH.drl': excellon(
                'Plated,1,2,PTH',
                ['T1C0.400'],
                ['T1', 'X8.0Y5.0', 'X13.0Y5.0']
            )
        }
    )
    const [round, cut, hole, ...others] = detail.pads
    const millimeters = (value) => Number((value / MILS_PER_MM).toFixed(3))
    const [[outline, inner]] = round.outlineRegions

    assert.deepEqual(others, [])
    assert.deepEqual(placeOf(round.x, round.y), [3, 5])
    assert.deepEqual([round.sizeTopX, round.sizeTopY].map(millimeters), [2, 2])
    for (const [loop, radius] of [
        [outline, 1],
        [inner, 0.3]
    ]) {
        for (const [x, y] of loop) {
            assertAbout(Math.hypot(x, y) / MILS_PER_MM, radius)
        }
    }

    // A pad is placed by its middle, and its hole stays where it was drilled.
    assert.deepEqual(placeOf(cut.x, cut.y), [7.75, 5])
    assert.deepEqual([cut.sizeTopX, cut.sizeTopY].map(millimeters), [1.5, 1])
    assert.equal(cut.outlineRegions, undefined)
    assert.equal(millimeters(cut.holeDiameter), 0.4)
    assert.equal(millimeters(cut.holeOffsetX), 0.25)

    assert.deepEqual(placeOf(hole.x, hole.y), [13, 5])
    assert.equal(hole.sizeTopX, undefined)
    assert.equal(millimeters(hole.holeDiameter), 0.4)
})

test('Only strokes that clear shapes touch become areas', () => {
    const { detail, imageOf, placeOf } = sceneOfTop([
        '%ADD10C,0.500*%',
        '%ADD11C,1.000*%',
        'D10*',
        `${at(1, 2)}D02*`,
        `${at(9, 2)}D01*`,
        // The box of this stroke holds the clear circle, the stroke does not.
        `${at(1, 3)}D02*`,
        `${at(9, 9)}D01*`,
        `${at(12, 5)}D02*`,
        'G03*',
        `${at(16, 5)}I2000J0D01*`,
        'G01*',
        '%LPC*%',
        'D11*',
        `${at(5, 2)}D03*`,
        `${at(14, 3)}D03*`,
        `${at(3, 8)}D03*`,
        '%LPD*%',
        'D10*',
        `${at(4, 2)}D02*`,
        `${at(6, 2)}D01*`
    ])
    const ends = detail.tracks.map(({ x1, y1, x2, y2 }) => [
        placeOf(x1, y1),
        placeOf(x2, y2)
    ])
    const half = 3.5 * 0.5 + (Math.PI * 0.25 ** 2) / 2

    assert.deepEqual(detail.arcs, [])
    assert.deepEqual(ends, [
        [
            [1, 3],
            [9, 9]
        ],
        [
            [4, 2],
            [6, 2]
        ]
    ])
    assert.equal(detail.polygons.length, 4)
    for (const item of detail.polygons.slice(0, 2)) {
        // A clear circle leaves a little more than its middle does.
        assertAbout(sizeOf(imageOf(item)), half, 0.03)
    }
    for (const item of detail.polygons) {
        assert.equal(item.layerId, detail.tracks[0].layerId)
        assert.equal(item.hasSolderMask, true)
    }
})

test('Every part that a clear shape leaves is compared with the solder mask', () => {
    const { detail, imageOf } = sceneOfTop(
        [
            '%ADD10C,0.500*%',
            '%ADD11R,2.000X1.000*%',
            ...area(1, 1, 9, 5),
            'D11*',
            `${at(12, 3)}D03*`,
            `${at(16, 3)}D03*`,
            '%LPC*%',
            'D10*',
            `${at(5, 0)}D02*`,
            `${at(5, 6)}D01*`,
            // The right half of both pads.
            ...area(12, 2, 14, 4),
            ...area(16, 2, 18, 4)
        ],
        {
            'sample-F_Mask.gbr': gerber('Soldermask,Top', [
                ...area(0, 0, 4.9, 6),
                ...area(10.5, 2, 12, 4),
                ...area(16, 2, 18, 4)
            ])
        }
    )

    assert.deepEqual(
        detail.polygons.map((item) => [
            AreaSamples.covers(imageOf(item), 2, 3),
            item.solderMaskOpening === true
        ]),
        [
            [true, true],
            [false, false]
        ]
    )
    // The mask is open over what is left of the first pad. Over the second
    // one, it is only open where nothing is left.
    assert.deepEqual(
        detail.pads.map((pad) => pad.hasTopSolderMaskOpening),
        [true, false]
    )
})

test('Flashes of the silkscreen are drawn', () => {
    const { detail, imageOf, placeOf } = sceneOf({
        'sample-F_SilkS.gbr': gerber('Legend,Top', [
            TRIANGLE,
            '%ADD10C,0.400*%',
            '%ADD11O,1.500X0.500*%',
            '%ADD12R,1.000X0.600*%',
            '%ADD13MARK*%',
            '%ADD14C,1.200X0.800*%',
            'D10*',
            `${at(2, 2)}D03*`,
            '%LR90*%',
            'D11*',
            `${at(4, 2)}D03*`,
            '%LR0*%',
            'D12*',
            `${at(6, 2)}D03*`,
            '%LMX*%',
            'D13*',
            `${at(8, 2)}D03*`,
            '%LMN*%',
            'D14*',
            `${at(10, 2)}D03*`
        ])
    })
    const { tracks, fills, drillCutouts } = detail.silkscreen.top
    const [rectangle, triangle, ring] = fills.map(imageOf)

    // A dot is a stroke without a length.
    assert.deepEqual(
        tracks.map(({ x1, y1, x2, y2, width }) => [
            placeOf(x1, y1),
            placeOf(x2, y2),
            Number((width / MILS_PER_MM).toFixed(3))
        ]),
        [
            [[2, 2], [2, 2], 0.4],
            [[4, 1.5], [4, 2.5], 0.5]
        ]
    )
    assert.equal(fills.length, 3)
    assert.ok(fills.every(({ isStroke }) => !isStroke))
    assertAbout(sizeOf(rectangle), 0.6)
    assert.ok(AreaSamples.covers(rectangle, 6.45, 2.25))
    assertAbout(sizeOf(triangle), 0.18)
    assert.ok(AreaSamples.covers(triangle, 7.5, 2))
    assert.equal(ring[0].length, 2)
    assertAbout(sizeOf(ring), Math.PI * (0.6 ** 2 - 0.4 ** 2), 0.01)
    assert.deepEqual(drillCutouts, [])
    assert.deepEqual(detail.silkscreen.bottom.tracks, [])
})

test('Clear shapes of the silkscreen cut what was drawn before them', () => {
    const { detail, imageOf } = sceneOf({
        'sample-B_SilkS.gbr': gerber('Legend,Bot', [
            '%ADD10C,0.200*%',
            '%ADD11C,1.000*%',
            ...area(1, 1, 5, 5),
            '%LPC*%',
            'D10*',
            `${at(2, 3)}D02*`,
            `${at(4, 3)}D01*`,
            '%LPD*%',
            'D11*',
            `${at(3, 3)}D03*`,
            `${at(8, 3)}D02*`,
            `${at(12, 3)}D01*`,
            '%LPC*%',
            ...area(9, 2, 11, 4)
        ])
    })
    const { tracks, fills, drillCutouts } = detail.silkscreen.bottom

    assert.equal(tracks.length, 1)
    assert.equal(fills.length, 3)
    assert.equal(fills[0].holes.length, 1)
    assertAbout(sizeOf(imageOf(fills[0])), 16 - 0.4 - Math.PI / 100)
    for (const item of fills.slice(1)) {
        assertAbout(sizeOf(imageOf(item)), 1 + Math.PI / 8)
    }
    // Both ends of the stroke have to look as wide as the whole one beside them.
    assert.deepEqual(
        fills.map(({ isStroke }) => isStroke),
        [undefined, true, true]
    )
    assert.deepEqual(drillCutouts, [])
})

test('Shapes with damaged numbers neither cut nor stop a scene', () => {
    const document = GerberFiles.board({
        'sample-F_Cu.gbr': gerber('Copper,L1,Top', [
            '%ADD10C,1.000*%',
            ...area(1, 1, 9, 5),
            '%LPC*%',
            'D10*',
            `${at(3, 3)}D03*`,
            `${at(5, 3)}D03*`,
            `${at(5, 3)}D02*`,
            `${at(7, 3)}D01*`
        ])
    })
    const [layer] = document.pcb.fabrication.layers
    const [region, , flash, line] = layer.primitives
    Object.assign(flash, { shape: 'macro', primitives: [null] })
    Object.assign(line, { x1: Infinity, x2: Infinity })
    layer.primitives.push({ ...region, polarity: 'clear', points: null })
    const { polygons } = PcbScene3dBuilder.build(document).detail

    assert.equal(polygons[0].holes.length, 1)
})
