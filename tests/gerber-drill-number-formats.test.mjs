import assert from 'node:assert/strict'
import test from 'node:test'

import { GerberFiles } from './helpers/GerberFiles.mjs'

/** Places that every file states, in its own unit. */
const PLACES = {
    mm: [
        [12.5, 105.25],
        [-7.25, 0.4],
        [0, 100]
    ],
    inch: [
        [0.5, 4.125],
        [-0.25, 0.01],
        [0, 10]
    ]
}

/** Header lines, the digits before and after the point that they stand for, and the zeros that numbers keep. */
const HEADERS = {
    mm: [
        [['METRIC'], '3:3', 'TZ'],
        [['M71'], '3:3', 'TZ'],
        [['METRIC,TZ'], '3:3', 'TZ'],
        [['METRIC,LZ'], '3:3', 'LZ'],
        [['METRIC,TZ,000.000'], '3:3', 'TZ'],
        [['METRIC,LZ,000.000'], '3:3', 'LZ'],
        [['METRIC,TZ,000.00'], '3:2', 'TZ'],
        [['METRIC,LZ,0000.00'], '4:2', 'LZ'],
        [['METRIC,0000.00'], '4:2', 'TZ'],
        [
            [
                '; FORMAT={3:3/ absolute / metric / suppress trailing zeros}',
                'FMAT,2',
                'METRIC,LZ'
            ],
            '3:3',
            'LZ'
        ],
        [
            [
                '; FORMAT={3:2/ absolute / metric / suppress leading zeros}',
                'FMAT,2',
                'METRIC,TZ'
            ],
            '3:2',
            'TZ'
        ],
        [[';FILE_FORMAT=4:4', 'METRIC,LZ'], '4:4', 'LZ'],
        [['METRIC,LZ', ';FILE_FORMAT=4:3'], '4:3', 'LZ'],
        // The comment is about this file, and the line has three formats only.
        [[';FILE_FORMAT=4:4', 'METRIC,TZ,000.000'], '4:4', 'TZ']
    ],
    inch: [
        [['INCH'], '2:4', 'TZ'],
        [['M72'], '2:4', 'TZ'],
        [['INCH,TZ'], '2:4', 'TZ'],
        [['INCH,LZ'], '2:4', 'LZ'],
        [['INCH,LZ,00.0000'], '2:4', 'LZ'],
        [['INCH,TZ,00.000'], '2:3', 'TZ'],
        [
            [
                '; FORMAT={2:4/ absolute / inch / keep zeros}',
                'FMAT,2',
                'INCH,TZ'
            ],
            '2:4',
            'TZ'
        ],
        [[';FILE_FORMAT=2:5', 'INCH,LZ'], '2:5', 'LZ']
    ]
}

/** Every command that states a place, a way, or a size. */
const PROGRAM = [
    'X10.000Y10.000',
    'R3X2.540',
    'R2X1.270Y-1.270',
    'X30.000Y10.000G85X33.500',
    'G93X5.000Y2.500',
    'X1.000Y1.000',
    'G32X40.000Y12.000A1.750',
    'X50.000Y12.000G84X3.200',
    'G00X10.000Y40.000',
    'M15',
    'G01X20.000',
    'G02X25.000Y35.000A5.000',
    'G03X30.000Y30.000I5.000J0.000',
    'M16',
    'G05',
    'M25',
    'X60.000Y60.000',
    'M01',
    'M02X7.500Y-0.250',
    'M08'
]

/**
 * Reads the holes of a file with a header of its own.
 * @param {string[]} header Header lines without tools.
 * @param {string[]} commands Commands after the tool selection.
 * @returns {object[]} Holes and slots.
 */
const holesOf = (header, commands) =>
    GerberFiles.layer(
        'sample.drl',
        [
            'M48',
            ...header,
            'T1C0.0200',
            '%',
            'G90',
            'T1',
            ...commands,
            'M30'
        ].join('\n')
    ).drills

/**
 * Writes a number without its decimal point.
 * @param {number} value Number.
 * @param {string} digits Digits before and after the point, such as `3:3`.
 * @param {'LZ' | 'TZ' | 'all'} zeros Zeros that stay: the leading ones, the trailing ones, or both.
 * @returns {string}
 */
function withoutPoint(value, digits, zeros) {
    const [before, after] = digits.split(':').map(Number)
    const number = String(Math.round(Math.abs(value) * 10 ** after)).padStart(
        before + after,
        '0'
    )
    const suppressed = { LZ: /(?<=\d)0+$/u, TZ: /^0+(?=\d)/u }[zeros]
    return (
        (value < 0 ? '-' : '') +
        (suppressed ? number.replace(suppressed, '') : number)
    )
}

test('Drill files without decimal points are read with the digits of their header', () => {
    for (const [unit, headers] of Object.entries(HEADERS)) {
        const scale = unit === 'inch' ? 25.4 : 1
        const expected = PLACES[unit].map((place) =>
            place.map((value) => Number((value * scale).toFixed(6)))
        )
        for (const [header, digits, zeros] of headers) {
            for (const write of [
                (value) => withoutPoint(value, digits, zeros),
                (value) => withoutPoint(value, digits, 'all'),
                (value) => value.toFixed(3)
            ]) {
                const commands = PLACES[unit].map(
                    ([x, y]) => `X${write(x)}Y${write(y)}`
                )

                assert.deepEqual(
                    holesOf(header, commands).map(({ x, y }) => [x, y]),
                    expected,
                    [...header, ...commands].join(' ')
                )
            }
        }
    }
})

test('Every unit of a drill file has digits of its own', () => {
    const drills = holesOf(
        ['METRIC,TZ,0000.00'],
        ['X1250Y2500', 'M72', 'X5000Y10000', 'M71', 'X1250Y2500']
    )

    assert.deepEqual(
        drills.map(({ x, y }) => [x, y]),
        [
            [12.5, 25],
            [12.7, 25.4],
            [12.5, 25]
        ]
    )
})

test('Drill files with damaged digits in their header are still read', () => {
    for (const header of [
        ['METRIC,TZ', ';FILE_FORMAT=999999999999:3'],
        ['METRIC,LZ', ';FILE_FORMAT=3:999999999999'],
        ['METRIC,TZ', '; FORMAT={3:10/ absolute / metric / keep zeros}'],
        ['METRIC,TZ,0000000000.0'],
        ['METRIC,LZ,0.0000000000']
    ]) {
        assert.deepEqual(
            holesOf(header, ['X012500Y003000']).map(({ x, y }) => [x, y]),
            [[12.5, 3]],
            header.join(' ')
        )
    }
})

test('All drill commands read numbers without a decimal point', () => {
    const expected = holesOf(['METRIC'], PROGRAM)

    // Arcs give many short slots, all others one hole or slot each.
    assert.equal(expected.filter(({ type }) => type !== 'slot').length, 11)
    for (const [header, digits, zeros] of HEADERS.mm) {
        // Two decimals are too few for some of the numbers.
        if (digits.endsWith(':2')) continue
        const commands = PROGRAM.map((line) =>
            line.replace(/(?<=[XYIJA])-?\d+\.\d+/gu, (number) =>
                withoutPoint(Number(number), digits, zeros)
            )
        )

        assert.deepEqual(holesOf(header, commands), expected, header.join(' '))
    }
})
