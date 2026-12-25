import assert from 'node:assert/strict'
import test from 'node:test'

import { AreaSamples } from './helpers/AreaSamples.mjs'
import { GerberFiles } from './helpers/GerberFiles.mjs'

const { excellon, gerber, layer } = GerberFiles

const PLATED = 'Plated,1,2,PTH'
const NON_PLATED = 'NonPlated,1,2,NPTH'

/**
 * Reads the holes of an Excellon file with one tool of a millimeter.
 * @param {string[]} commands Commands after the tool selection.
 * @returns {object[]} Holes.
 */
const holesOf = (commands) =>
    layer(
        'sample.drl',
        excellon(PLATED, ['T1C1.000', 'T2C0.500'], ['T1', ...commands])
    ).drills

/**
 * Describes holes in short: a place for a hole, and both ends of a slot.
 * @param {object[]} holes Holes.
 * @returns {number[][]}
 */
const placesOf = (holes) =>
    holes.map(({ type, x, y, x1, y1, x2, y2 }) =>
        type === 'slot' ? [x1, y1, x2, y2] : [x, y]
    )

/**
 * Checks that slots follow a circle from one angle to another.
 * @param {object[]} slots Slots.
 * @param {{ x: number, y: number, radius: number, from: number, to: number }} course Circle and angles in degrees, which rise for a counterclockwise way.
 * @returns {void}
 */
function assertFollows(slots, { x, y, radius, from, to }) {
    const at = (degrees) => {
        const radians = (degrees * Math.PI) / 180
        return [x + radius * Math.cos(radians), y + radius * Math.sin(radians)]
    }
    let [lastX, lastY] = at(from)
    let turned = 0

    for (const slot of slots) {
        assert.equal(slot.type, 'slot')
        assert.ok(Math.hypot(slot.x1 - lastX, slot.y1 - lastY) < 0.0001)
        assert.ok(
            Math.abs(Math.hypot(slot.x2 - x, slot.y2 - y) - radius) < 0.0001
        )
        const cross =
            (slot.x1 - x) * (slot.y2 - y) - (slot.y1 - y) * (slot.x2 - x)
        turned += (Math.asin(cross / radius ** 2) * 180) / Math.PI
        ;[lastX, lastY] = [slot.x2, slot.y2]
    }

    const [endX, endY] = at(to)
    assert.ok(Math.hypot(endX - lastX, endY - lastY) < 0.0001)
    assert.ok(Math.abs(turned - (to - from)) < 0.01, `${turned} degrees`)
    // Straight parts stay close to a circle.
    assert.ok(slots.length >= Math.abs(to - from) / 5)
}

test('Routed arcs keep their curve and direction', () => {
    const quarter = holesOf([
        'G00X10.0Y0.0',
        'M15',
        'G03X0.0Y10.0A10.0',
        'M16',
        'G00X10.0Y0.0',
        'M15',
        'G02X0.0Y10.0A10.0',
        'M16'
    ])
    const middle = quarter.length / 2

    assertFollows(quarter.slice(0, middle), {
        x: 0,
        y: 0,
        radius: 10,
        from: 0,
        to: 90
    })
    // The other direction turns around another center.
    assertFollows(quarter.slice(middle), {
        x: 10,
        y: 10,
        radius: 10,
        from: 270,
        to: 180
    })
})

test('Random arcs are the same with a radius and with a center', () => {
    const random = AreaSamples.random(19)
    for (let round = 0; round < 60; round += 1) {
        const [x, y] = [random(-20000, 20000), random(-20000, 20000)].map(
            (value) => value / 1000
        )
        const radius = random(500, 9000) / 1000
        const from = random(0, 359)
        const sweep = random(5, 179) * (round % 2 ? 1 : -1)
        const place = (degrees) =>
            [Math.cos, Math.sin].map(
                (part, axis) =>
                    [x, y][axis] + radius * part((degrees * Math.PI) / 180)
            )
        const write = ([toX, toY]) => `X${toX.toFixed(6)}Y${toY.toFixed(6)}`
        const start = place(from)
        const command = `${sweep > 0 ? 'G03' : 'G02'}${write(place(from + sweep))}`
        const read = (values) =>
            holesOf([`G00${write(start)}`, 'M15', command + values, 'M16'])

        for (const values of [
            `A${radius}`,
            `I${(x - start[0]).toFixed(6)}J${(y - start[1]).toFixed(6)}`
        ]) {
            assertFollows(read(values), {
                x,
                y,
                radius,
                from,
                to: from + sweep
            })
        }
    }
})

test('Half circles and full circles are read as well', () => {
    const half = { x: 5, y: 5, radius: 5 }
    const start = ['G00X10.0Y5.0', 'M15']

    assertFollows(holesOf([...start, 'G03X0.0Y5.0A5.0']), {
        ...half,
        from: 0,
        to: 180
    })
    assertFollows(holesOf([...start, 'G02X0.0Y5.0A5.0']), {
        ...half,
        from: 0,
        to: -180
    })
    // Rounded coordinates lie a little further apart than two radii.
    assertFollows(holesOf([...start, 'G03X0.0Y5.0A4.999']), {
        ...half,
        from: 0,
        to: 180
    })
    for (const end of ['X10.0Y5.0', '']) {
        assertFollows(holesOf([...start, `G02${end}I-5.0J0.0`]), {
            ...half,
            from: 0,
            to: -360
        })
        assertFollows(holesOf([...start, `G03${end}I-5.0`]), {
            ...half,
            from: 0,
            to: 360
        })
    }
})

test('An arc without a radius of its own has the one before', () => {
    const slots = holesOf([
        'G00X10.0Y0.0',
        'M15',
        'G03X0.0Y10.0A10.0',
        'X-10.0Y0.0',
        'G01X-10.0Y-3.0',
        'G03X0.0Y-13.0',
        'M16'
    ])
    const straight = slots.findIndex(({ y2 }) => y2 === -3)

    assertFollows(slots.slice(0, straight), {
        x: 0,
        y: 0,
        radius: 10,
        from: 0,
        to: 180
    })
    assertFollows(slots.slice(straight + 1), {
        x: 0,
        y: -3,
        radius: 10,
        from: 180,
        to: 270
    })
})

test('Arcs of both drill file formats give the same holes', () => {
    const fromExcellon = holesOf([
        'G00X4.0Y5.0',
        'M15',
        'G01X9.0Y5.0',
        'G03X11.0Y7.0A2.0',
        'G02X13.0Y9.0I2.0J0.0',
        'M16'
    ])
    const fromGerber = layer(
        'sample.gbr',
        gerber(PLATED, [
            '%ADD10C,1.000*%',
            'D10*',
            'X4000Y5000D02*',
            'G01*',
            'X9000Y5000D01*',
            'G03*',
            'X11000Y7000I0J2000D01*',
            'G02*',
            'X13000Y9000I2000J0D01*'
        ])
    ).drills

    assert.equal(fromGerber.length, 1 + 18 + 18)
    assert.deepEqual(
        fromExcellon.map(({ tool: _tool, ...hole }) => hole),
        fromGerber
    )
})

test('Arcs in inches with implied decimals have their true size', () => {
    const text = [
        'M48',
        ';FILE_FORMAT=2:4',
        'INCH,TZ',
        'T1C0.0400',
        '%',
        'G05',
        'T1',
        'G00X10000Y0',
        'M15',
        'G03X0Y10000A10000',
        'M16',
        'M30'
    ].join('\n')
    const { drills, bounds } = layer('sample.drl', text)

    assertFollows(drills, { x: 0, y: 0, radius: 25.4, from: 0, to: 90 })
    assert.ok(Math.abs(bounds.maxX - 25.4 - 0.508) < 0.001)
    assert.ok(Math.abs(bounds.maxY - 25.4 - 0.508) < 0.001)
})

test('A tool cuts only while it is down', () => {
    for (const [name, commands, expected] of [
        [
            'a way that goes on without a G code',
            ['G00X1Y1', 'M15', 'G01X2Y1', 'X3Y1', 'Y2', 'M16', 'G05', 'X9Y9'],
            [
                [1, 1, 2, 1],
                [2, 1, 3, 1],
                [3, 1, 3, 2],
                [9, 9]
            ]
        ],
        [
            'moves between two ways',
            [
                'G00X1Y1',
                'M15',
                'G01X2Y1',
                'M17',
                'G01X5Y5',
                'G00X6Y6',
                'M14',
                'X7Y6',
                'M16'
            ],
            [
                [1, 1, 2, 1],
                [6, 6, 7, 6]
            ]
        ],
        [
            'holes after a way without the command to lift the tool',
            ['G00X1Y1', 'M15', 'G01X2Y1', 'G05', 'X5Y5', 'X6Y5'],
            [
                [1, 1, 2, 1],
                [5, 5],
                [6, 5]
            ]
        ],
        [
            'a file that never lowers its tool',
            ['G00X1Y1', 'G01X2Y1', 'X3Y1', 'G05', 'X5Y5', 'G1X6Y5'],
            [
                [1, 1, 2, 1],
                [2, 1, 3, 1],
                [5, 5],
                [5, 5, 6, 5]
            ]
        ],
        [
            'holes of the next tool',
            ['G00X1Y1', 'G01X2Y1', 'T2', 'X5Y5'],
            [
                [1, 1, 2, 1],
                [5, 5]
            ]
        ],
        [
            'an arc from an unknown place',
            ['M15', 'G02X5Y5A5', 'G01X6Y5'],
            [[5, 5, 6, 5]]
        ],
        [
            'an arc without a radius',
            ['G00X1Y1', 'M15', 'G02X3Y1', 'M16'],
            [[1, 1, 3, 1]]
        ]
    ]) {
        const decimals = commands.map((command) =>
            command.replace(/(?<=[XYA])\d+/gu, '$&.0')
        )
        assert.deepEqual(placesOf(holesOf(decimals)), expected, name)
    }
})

test('Every tool has the plating that its file states for it', () => {
    const attribute = (text) => `; #@! ${text}`
    const tools = [
        attribute('TA.AperFunction,Plated,PTH,ViaDrill'),
        'T1C0.300',
        attribute('TA.AperFunction,NonPlated,NPTH,ComponentDrill'),
        'T2C2.200',
        'T3C3.200',
        // Other attributes say nothing about the plating.
        attribute('TA.DrillTolerance,0.01,0.01'),
        'T4C1.500',
        // This function belongs to a file with one sort of holes.
        attribute('TA.AperFunction,ComponentDrill'),
        'T5C0.800',
        attribute('TA.AperFunction,NonPlated,NPTH,MechanicalDrill'),
        'T6C0.900',
        attribute('TD'),
        'T7C1.100'
    ]
    const platingOf = (fileFunction) =>
        layer(
            'sample.drl',
            excellon(
                fileFunction,
                tools,
                [1, 2, 3, 4, 5, 6, 7].flatMap((tool) => [
                    `T${tool}`,
                    `X${tool}.0Y1.0`,
                    `X${tool}.0Y3.0G85X${tool}.0Y4.0`
                ])
            )
        ).drills.map(({ plated }) => plated)
    const twice = (values) => values.flatMap((value) => [value, value])

    for (const [fileFunction, isPlated] of [
        ['MixedPlating,1,2', true],
        [PLATED, true],
        [NON_PLATED, false]
    ]) {
        assert.deepEqual(
            platingOf(fileFunction),
            twice([true, false, false, false, isPlated, false, isPlated]),
            fileFunction
        )
    }
})
