import assert from 'node:assert/strict'
import test from 'node:test'

import { AreaSamples } from './helpers/AreaSamples.mjs'
import { GerberFiles } from './helpers/GerberFiles.mjs'

const { excellon, layer } = GerberFiles

/**
 * Reads an Excellon file whose first tool of a millimeter is already picked up.
 * @param {string[]} commands Commands after the tool selection.
 * @returns {object} Layer.
 */
const layerOf = (commands) =>
    layer(
        'sample.drl',
        excellon(
            'Plated,1,2,PTH',
            ['T1C1.000', 'T2C0.500'],
            ['T1', ...commands]
        )
    )

/**
 * Describes the holes of a file in short: a place for a hole, and both ends of
 * a slot.
 * @param {string[]} commands Commands after the tool selection.
 * @returns {number[][]}
 */
const placesOf = (commands) =>
    layerOf(commands).drills.map(({ type, x, y, x1, y1, x2, y2 }) =>
        type === 'slot' ? [x1, y1, x2, y2] : [x, y]
    )

/**
 * Describes the round holes of a file with their diameter.
 * @param {string[]} commands Commands after the tool selection.
 * @returns {number[][]}
 */
const sizesOf = (commands) =>
    layerOf(commands).drills.map(({ x, y, diameter }) => [x, y, diameter])

/**
 * Writes random holes, rows, and slots twice: every place in full, and as short
 * as the format allows.
 * @param {number} seed Any whole number.
 * @returns {{ full: string[], short: string[] }} Commands of both files.
 */
function writeTwice(seed) {
    const random = AreaSamples.random(seed)
    const number = (value) => (value / 1000).toFixed(3)
    const full = []
    const short = []
    let last = { x: 0, y: 0 }
    let zero = { x: 0, y: 0 }
    let isRelative = false
    let isZeroNew = false

    const inFull = ({ x, y }) => `X${number(x)}Y${number(y)}`
    const inShort = (place) => {
        const from = last
        const start = isRelative ? from : zero
        const isWhole = isZeroNew && !isRelative
        const axes = ['x', 'y'].filter(
            (axis) => isWhole || place[axis] !== from[axis]
        )
        last = place
        isZeroNew = false
        return (axes.length ? axes : ['x'])
            .map(
                (axis) => axis.toUpperCase() + number(place[axis] - start[axis])
            )
            .join('')
    }
    const move = () => ({
        x: random(0, 2) ? random(-20000, 90000) : last.x,
        y: random(0, 2) ? random(-20000, 90000) : last.y
    })

    for (let index = 0; index < 40; index += 1) {
        // The first place is known before anything else happens.
        const kind = index ? random(0, 9) : 0
        const place = move()
        if (kind < 4) {
            full.push(inFull(place))
            short.push(inShort(place))
        } else if (kind < 6) {
            const step = { x: random(-3, 3) * 500, y: random(-3, 3) * 635 }
            const count = random(1, 12)
            full.push(inFull(place))
            short.push(inShort(place))
            for (let hole = 1; hole <= count; hole += 1) {
                last = { x: last.x + step.x, y: last.y + step.y }
                full.push(inFull(last))
            }
            const steps = [
                step.x || !step.y ? `X${number(step.x)}` : '',
                step.y ? `Y${number(step.y)}` : ''
            ]
            short.push(`R${count}${steps.join('')}`)
        } else if (kind < 8) {
            const start = inShort(place)
            const end = move()
            full.push(`${inFull(place)}G85${inFull(end)}`)
            short.push(`${start}G85${inShort(end)}`)
        } else if (kind < 9) {
            isRelative = !isRelative
            short.push(isRelative ? 'G91' : 'G90')
            isZeroNew = true
        } else {
            zero = { x: random(-9, 9) * 1000, y: random(-9, 9) * 1000 }
            short.push(`G93${inFull(zero)}`)
            isZeroNew = true
        }
    }
    return { full, short }
}

test('Files in short give the same holes as every place in full', () => {
    for (let seed = 1; seed <= 80; seed += 1) {
        const { full, short } = writeTwice(seed)
        const { drills, bounds } = layerOf(short)
        const expected = layerOf(full)

        assert.ok(drills.length > 20)
        assert.deepEqual(drills, expected.drills, `seed ${seed}`)
        assert.deepEqual(bounds, expected.bounds)
    }
})

test('A repeat drills a row that begins after the last hole', () => {
    assert.deepEqual(
        placesOf(['X10.0Y5.0', 'R3X2.0', 'R2X1.0Y-1.5', 'Y7.0', 'R1Y0.5']),
        [
            [10, 5],
            [12, 5],
            [14, 5],
            [16, 5],
            [17, 3.5],
            [18, 2],
            [18, 7],
            [18, 7.5]
        ]
    )
})

test('A new zero point moves the places after it and drills nothing', () => {
    assert.deepEqual(
        placesOf([
            'G93X0Y0',
            'X1.0Y2.0',
            'G93X5.0Y-1.0',
            'X1.0Y2.0',
            'X3.0G85X4.0',
            'R1Y4.0',
            'G93X0Y0',
            'X1.0Y2.0'
        ]),
        [
            [1, 2],
            [6, 1],
            [8, 1, 9, 1],
            [9, 5],
            [1, 2]
        ]
    )
    // An axis that is left out keeps the value that the file has stated.
    assert.deepEqual(
        placesOf(['X1.0Y2.0', 'G93X10.0Y20.0', 'X3.0', 'G93X0Y0', 'Y5.0']),
        [
            [1, 2],
            [13, 22],
            [3, 5]
        ]
    )
    // Before the first place the tool stands at the zero point.
    assert.deepEqual(placesOf(['G93X5.0Y3.0', 'X1.0']), [[6, 3]])
})

test('Slots leave out an axis that stays the same', () => {
    const commands = [
        'X10.0Y10.0G85X12.0',
        'X14.0G85Y13.0',
        'Y20.0G85X15.0Y21.0',
        'X1.0Y1.0',
        'G85X3.0',
        'X0Y0G87Y4.0Z-1.5U0.2'
    ]

    assert.deepEqual(placesOf(commands), [
        [10, 10, 12, 10],
        [14, 10, 14, 13],
        [14, 20, 15, 21],
        [1, 1],
        [1, 1, 3, 1],
        [0, 0, 0, 4]
    ])
    for (const { diameter, tool, plated } of layerOf(commands).drills) {
        assert.deepEqual([diameter, tool, plated], [1, 'T01', true])
    }
})

test('Milled circles have the size that the file states', () => {
    assert.deepEqual(
        sizesOf([
            'X1.0Y1.0',
            'G32X10.0Y10.0A3.0',
            'G33X20.0',
            'X25.0',
            'G33A2.0',
            // No hole is smaller than its tool.
            'G32X30.0A0.2',
            'X5.0Y6.0G84X4.0',
            'X7.0'
        ]),
        [
            [1, 1, 1],
            [10, 10, 6],
            [20, 10, 6],
            [25, 10, 1],
            [25, 10, 4],
            [30, 10, 1],
            [5, 6, 4],
            [7, 6, 1]
        ]
    )
})

test('Pauses, parking places, and camera targets are no holes', () => {
    assert.deepEqual(
        placesOf([
            'G04X5.0',
            'X1.0Y2.0',
            'G04X5.0',
            'M00X50.0Y50.0',
            'M06X50.0Y50.0',
            'M09X50.0Y50.0',
            'G35X7.0Y7.0',
            'G36X8.0Y7.0',
            'G45X7.0Y7.0',
            'G46X8.0Y7.0',
            'Y3.0',
            // The camera only moves this hole to its target.
            'G38X4.0Y4.0',
            'M30X0Y0'
        ]),
        [
            [1, 2],
            [1, 3],
            [4, 4]
        ]
    )
})

test('Relative places count from the tool', () => {
    assert.deepEqual(
        placesOf([
            'X10.0Y10.0',
            'G91',
            'X2.0',
            'Y2.0',
            'X1.0Y1.0G85X3.0',
            'R2Y1.0',
            // The tool stays where it is when the zero point moves.
            'G93X5.0Y5.0',
            'X1.0',
            'G93X0Y0',
            'G90',
            'X1.0Y1.0'
        ]),
        [
            [10, 10],
            [12, 10],
            [12, 12],
            [13, 13, 16, 13],
            [16, 14],
            [16, 15],
            [17, 15],
            [1, 1]
        ]
    )

    const header = (switches) =>
        layer(
            'sample.drl',
            [
                'M48',
                'METRIC',
                switches,
                'T1C1.000',
                '%',
                'T1',
                'X1.0Y1.0',
                'X1.0Y1.0',
                'M30'
            ].join('\n')
        ).drills.map(({ x, y }) => [x, y])
    assert.deepEqual(header('ICI,ON'), [
        [1, 1],
        [2, 2]
    ])
    assert.deepEqual(header('ICI,OFF'), [
        [1, 1],
        [1, 1]
    ])
})

test('A pattern is repeated from its last place', () => {
    assert.deepEqual(
        placesOf([
            'X0Y9.0',
            'M25',
            'X1.0Y1.0',
            'X2.0G85X3.0',
            'M01',
            'M02X10.0Y0',
            'M02X10.0Y0.5',
            // Without a step the next repeat counts from the pattern again.
            'M02',
            'M02Y5.0',
            'M08',
            'X1.0Y9.0'
        ]),
        [
            [0, 9],
            [1, 1],
            [2, 1, 3, 1],
            [11, 1],
            [12, 1, 13, 1],
            [21, 1.5],
            [22, 1.5, 23, 1.5],
            [1, 6],
            [2, 6, 3, 6],
            [1, 9]
        ]
    )
})

test('Patterns of patterns fill a panel', () => {
    const rows = placesOf([
        'M25',
        'X1.0Y1.0',
        'M01',
        'R3M02X2.0',
        'M01',
        'R2M02Y10.0',
        'M01',
        'M02X100.0',
        'M08'
    ])
    const expected = [0, 100].flatMap((panel) =>
        [0, 10, 20].flatMap((row) =>
            [0, 2, 4, 6].map((column) => [1 + panel + column, 1 + row])
        )
    )
    assert.deepEqual(rows, expected)

    // The end of the header begins a pattern as well.
    assert.deepEqual(placesOf(['X1.0Y1.0', 'M01', 'M02X4.0', 'M30']), [
        [1, 1],
        [5, 1]
    ])
    // Nothing is left to repeat after the last pattern.
    assert.deepEqual(
        placesOf(['X1.0Y1.0', 'M01', 'M08', 'M02X4.0', 'X2.0', 'M02X4.0']),
        [
            [1, 1],
            [2, 1]
        ]
    )
})

test('Repeated patterns are mirrored before their axes are exchanged', () => {
    const pattern = ['M25', 'X1.0Y2.0', 'X3.0G85Y5.0', 'M01']
    const turned = [
        ...pattern,
        'M02X10.0Y0M80',
        'M02X10.0Y0M90',
        'M02X10.0Y0M70',
        'M02X10.0Y0M80M70',
        'M02X10.0Y0M80M90M70',
        'M08'
    ]
    const expected = [
        [1, 2],
        [3, 2, 3, 5],
        [9, 2],
        [7, 2, 7, 5],
        [21, -2],
        [23, -2, 23, -5],
        [32, 1],
        [32, 3, 35, 3],
        [42, -1],
        [42, -3, 45, -3],
        [48, -1],
        [48, -3, 45, -3]
    ]
    assert.deepEqual(placesOf(turned), expected)

    // The zero point of the program is what a pattern turns around.
    assert.deepEqual(
        placesOf(['G93X100.0Y50.0', ...turned]),
        expected.map((place) =>
            place.map((value, axis) => value + (axis % 2 ? 50 : 100))
        )
    )
})

test('The older format repeats patterns with codes of its own', () => {
    const older = new Map([
        ['M01', 'M24'],
        ['M02', 'M26'],
        ['M08', 'M27'],
        ['M80', 'M21'],
        ['M90', 'M22'],
        ['M70', 'M23']
    ])
    const commands = [
        'M25',
        'X1.0Y2.0',
        'M01',
        'M02X10.0Y0M80',
        'M02X10.0Y0M90',
        'M02X10.0Y0M70',
        'M01',
        'R2M02X100.0',
        'M08'
    ]
    const translated = commands.map((command) =>
        command.replace(/M\d\d/gu, (code) => older.get(code) || code)
    )

    assert.ok(translated.includes('M26X10.0Y0M21'))
    assert.equal(placesOf(translated).length, 12)
    assert.deepEqual(placesOf(translated), placesOf(commands))
})

test('A tool is picked up with its speed, its size, or its index', () => {
    const tools = layerOf([
        'X1.0Y1.0',
        'T2F200S61',
        'X2.0',
        'T0104',
        'X3.0',
        'T2X4.0Y2.0',
        // Outside of the header a definition also picks up its tool.
        'T3F200S65C2.000',
        'X5.0'
    ]).drills.map(({ x, y, diameter, tool }) => [x, y, diameter, tool])

    assert.deepEqual(tools, [
        [1, 1, 1, 'T01'],
        [2, 1, 0.5, 'T02'],
        [3, 1, 1, 'T01'],
        [4, 2, 0.5, 'T02'],
        [5, 2, 2, 'T03']
    ])
})

test('Line numbers and texts do not change what a line does', () => {
    assert.deepEqual(
        sizesOf([
            'N10X1.0Y1.0',
            'N20 R1X1.0',
            '(T2 at X5.0 Y5.0)',
            'X3.0Y1.0 ; not X9.0',
            'M47,LOAD T2 AT X5.0Y5.0',
            'DRILL X AND Y',
            'X AND Y',
            'N30T2',
            // An axis without a number is zero.
            'XY2.0',
            'X4.0Y1.0*',
            // Behind another command this is a height and no repeat.
            'G81Z-1.5R2X5.0Y1.0'
        ]),
        [
            [1, 1, 1],
            [2, 1, 1],
            [3, 1, 1],
            [0, 2, 0.5],
            [4, 1, 0.5],
            [5, 1, 0.5]
        ]
    )
})

test('Commands with unknown holes give a warning and no invented holes', () => {
    const samples = [
        [['M97,PRIVATE', 'X5.0Y5.0'], 'M97', []],
        [['M98,PRIVATE X5.0Y5.0'], 'M98', []],
        [['M99,PRIVATE', 'X5.0Y5.0'], 'M99', []],
        [['P3X1.0'], 'P', []],
        [['G39X5.0Y5.0'], 'G39', []],
        // Both corners of these groups are holes for sure.
        [['G82', 'X5.0Y5.0', 'X9.0Y7.0'], 'G82', ['5,5', '9,7']],
        [['G83', 'X5.0Y5.0', 'X9.0Y5.0'], 'G83', ['5,5', '9,5']]
    ]
    for (const [commands, name, corners] of samples) {
        const { drills, diagnostics } = layerOf([
            'X1.0Y1.0',
            ...commands,
            'X2.0Y1.0',
            ...commands,
            'X3.0Y1.0'
        ])

        assert.deepEqual(
            drills.map(({ x, y }) => `${x},${y}`),
            ['1,1', ...corners, '2,1', ...corners, '3,1'],
            name
        )
        assert.equal(diagnostics.length, 1, name)
        assert.equal(diagnostics[0].severity, 'warning')
        assert.match(diagnostics[0].message, new RegExp(`\\b${name}\\b`, 'u'))
        assert.doesNotMatch(diagnostics[0].message, /PRIVATE/u)
    }
    assert.deepEqual(layerOf(['X1.0Y1.0', 'R2X1.0']).diagnostics, [])
})

test('A damaged file cannot repeat its holes without end', () => {
    const { drills, diagnostics } = layerOf([
        'M25',
        'X0Y0',
        'R999X1.0',
        ...Array(9).fill(['M01', 'R9999M02X0.001Y0.001']).flat(),
        'M08',
        'X5.0Y5.0'
    ])

    assert.ok(drills.length <= 1_000_001)
    assert.deepEqual(
        [drills.at(-1).x, drills.at(-1).y, diagnostics.length],
        [5, 5, 1]
    )
    assert.match(diagnostics[0].message, /too many/u)
})
