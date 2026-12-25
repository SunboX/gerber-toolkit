import assert from 'node:assert/strict'
import test from 'node:test'

import { GerberParser } from '../src/legacy-parser.mjs'
import { PcbInteractionIndex } from '../src/legacy-renderers.mjs'

/**
 * Reads made-up commands as one file in millimeters with three decimals.
 * @param {string[]} commands Gerber commands.
 * @param {string} [name] File name.
 * @returns {object} Document.
 */
function read(commands, name = 'sample-F_Cu.gbr') {
    return GerberParser.parseArrayBuffer(
        name,
        new TextEncoder().encode(
            ['%FSLAX33Y33*%', '%MOMM*%', ...commands, 'M02*'].join('\n')
        )
    )
}

/**
 * Checks points on a drawing and beside it, all further than the tolerance from
 * every edge.
 * @param {object} document Document.
 * @param {number[][]} on Points that lie on a shape.
 * @param {number[][]} beside Points that lie beside all shapes.
 * @returns {void}
 */
function checkClicks(document, on, beside) {
    const items = PcbInteractionIndex.build(document)
    const count = ([x, y]) =>
        PcbInteractionIndex.hitTestItems(items, { x, y }).length
    for (const point of on) assert.equal(count(point), 1, `on ${point}`)
    for (const point of beside) assert.equal(count(point), 0, `beside ${point}`)
}

test('A click hits a turned pad only where it is drawn', () => {
    // A bar of 6 by 1 mm, turned by 45 degrees in its macro and by its flash.
    const on = [
        [10, 10],
        [11.8, 11.8],
        [8.2, 8.2]
    ]
    const beside = [
        [11.8, 8.2],
        [8.2, 11.8],
        [11, 9]
    ]
    for (const commands of [
        ['%AMBAR*21,1,6.0,1.0,0,0,45*%', '%ADD10BAR*%', 'D10*'],
        ['%ADD10R,6.000X1.000*%', 'D10*', '%LR45.0*%'],
        ['%ADD10O,6.000X1.000*%', 'D10*', '%LR45.0*%']
    ]) {
        checkClicks(read([...commands, 'X10000Y10000D03*']), on, beside)
    }
})

test('A click beside the corners of a round pad or hole hits nothing', () => {
    const flash = ['%ADD10C,4.000*%', 'D10*', 'X10000Y10000D03*']
    const on = [
        [10, 10],
        [11.9, 10],
        [11.3, 8.7]
    ]
    const beside = [
        [11.8, 11.8],
        [8.2, 11.8]
    ]

    checkClicks(read(flash), on, beside)
    checkClicks(
        read(
            ['%TF.FileFunction,Plated,1,2,PTH,Drill*%', ...flash],
            'sample-PTH-drl.gbr'
        ),
        on,
        beside
    )
})

test('A click into the openings of a pad hits nothing', () => {
    checkClicks(
        read(['%ADD10C,6.000X3.000*%', 'D10*', 'X10000Y10000D03*']),
        [
            [12.2, 10],
            [10, 7.8]
        ],
        [
            [10, 10],
            [11, 10]
        ]
    )
    // Thermal pad with gaps of 1 mm along both axes.
    checkClicks(
        read([
            '%AMTHERMAL*7,0,0,6.0,3.0,1.0,0*%',
            '%ADD10THERMAL*%',
            'D10*',
            'X10000Y10000D03*'
        ]),
        [
            [11.6, 11.6],
            [8.4, 11.6]
        ],
        [
            [10, 10],
            [12.2, 10],
            [10, 7.8]
        ]
    )
})

test('A click hits an area within its border', () => {
    checkClicks(
        read([
            'G36*',
            'X0Y0D02*',
            'X10000Y0D01*',
            'X10000Y2000D01*',
            'X2000Y2000D01*',
            'X2000Y10000D01*',
            'X0Y10000D01*',
            'X0Y0D01*',
            'G37*'
        ]),
        [
            [1, 9],
            [9, 1],
            [1, 1]
        ],
        [
            [5, 5],
            [9, 9]
        ]
    )
})

test('A click hits the shapes of a flashed block, not the space between', () => {
    checkClicks(
        read([
            '%ADD10R,6.000X1.000*%',
            '%ADD11C,1.000*%',
            '%ABD12*%',
            'D10*',
            'X0Y0D03*',
            'D11*',
            'X0Y5000D02*',
            'X5000Y5000D01*',
            '%AB*%',
            'D12*',
            '%LR90.0*%',
            'X20000Y10000D03*'
        ]),
        [
            [20, 7.5],
            [20, 12.5],
            [15, 14.5]
        ],
        [
            [22.5, 10],
            [17.5, 12],
            [15, 9]
        ]
    )
})

test('The tolerance of a click counts around the drawn shape', () => {
    const items = PcbInteractionIndex.build(
        read(['%ADD10C,4.000*%', 'D10*', 'X10000Y10000D03*'])
    )
    const hits = (distance, tolerance) =>
        PcbInteractionIndex.hitTestItems(
            items,
            {
                x: 10 + distance * Math.SQRT1_2,
                y: 10 + distance * Math.SQRT1_2
            },
            { tolerance }
        ).length

    assert.equal(hits(2.15), 1)
    assert.equal(hits(2.25), 0)
    assert.equal(hits(2.45, 0.5), 1)
    assert.equal(hits(2.55, 0.5), 0)
})

test('A pad with damaged numbers keeps its frame for clicks', () => {
    const layer = {
        id: 'top',
        role: 'top-copper',
        primitives: [{ type: 'flash', x: 1, y: 1, diameter: 2 }]
    }
    checkClicks(
        { pcb: { fabrication: { layers: [layer] } } },
        [
            [1, 1],
            [1.9, 1.9]
        ],
        [[2.5, 1]]
    )
})
