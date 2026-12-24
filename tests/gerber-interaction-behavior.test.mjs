import assert from 'node:assert/strict'
import test from 'node:test'

import { GerberParser } from '../src/legacy-parser.mjs'
import { PcbInteractionIndex } from '../src/legacy-renderers.mjs'

test('PcbInteractionIndex preserves mask drill route and slot bounds', () => {
    const document = {
        pcb: {
            fabrication: {
                layers: [
                    {
                        id: 'top-mask',
                        role: 'top-soldermask',
                        primitives: [
                            {
                                type: 'flash',
                                x: 1,
                                y: 2,
                                diameter: 2
                            }
                        ],
                        drills: []
                    },
                    {
                        id: 'top-copper',
                        role: 'top-copper',
                        primitives: [
                            {
                                type: 'line',
                                x1: 4,
                                y1: 5,
                                x2: 8,
                                y2: 5,
                                width: 0.4
                            }
                        ],
                        drills: []
                    },
                    {
                        id: 'drill',
                        role: 'plated-drill',
                        primitives: [],
                        drills: [
                            { x: 10, y: 10, diameter: 1 },
                            {
                                type: 'slot',
                                x1: 12,
                                y1: 10,
                                x2: 14,
                                y2: 10,
                                diameter: 0.6
                            }
                        ]
                    }
                ]
            }
        }
    }

    const items = PcbInteractionIndex.build(document)

    assert.deepEqual(
        items.map((item) => item.kind),
        ['flash', 'line', 'drill', 'slot']
    )
    assert.deepEqual(
        items.map((item) => item.bounds),
        [
            { minX: 0, minY: 1, maxX: 2, maxY: 3 },
            { minX: 3.8, minY: 4.8, maxX: 8.2, maxY: 5.2 },
            { minX: 9.5, minY: 9.5, maxX: 10.5, maxY: 10.5 },
            { minX: 11.7, minY: 9.7, maxX: 14.3, maxY: 10.3 }
        ]
    )

    const hits = PcbInteractionIndex.hitTestItems(
        items,
        { x: 13, y: 10 },
        { tolerance: 0.01 }
    )
    assert.deepEqual(
        hits.map((item) => item.kind),
        ['slot']
    )
})

const MADE_UP_BOARD = GerberParser.fromLayers(
    'sample',
    Object.entries({
        'sample-F_Cu.gbr': [
            '%TF.FileFunction,Copper,L1,Top*%',
            '%ADD10C,0.400*%',
            '%ADD11C,0.600*%',
            '%ADD12C,1.600*%',
            // A slanted track, a ring, a zone, a via, and a pad.
            'D10*',
            'X0Y0D02*',
            'X10000Y10000D01*',
            'G75*',
            'G03*',
            'X25000Y5000D02*',
            'X25000Y5000I-5000J0D01*',
            'G01*',
            'G36*',
            'X30000Y0D02*',
            'X34000Y0D01*',
            'X34000Y4000D01*',
            'X30000Y0D01*',
            'G37*',
            'D11*',
            'X40000Y5000D03*',
            'D12*',
            'X45000Y5000D03*'
        ],
        'sample-B_Cu.gbr': [
            '%TF.FileFunction,Copper,L2,Bot*%',
            '%ADD12C,1.600*%',
            'D12*',
            'X45000Y5000D03*'
        ],
        'sample-F_Mask.gbr': [
            '%TF.FileFunction,Soldermask,Top*%',
            '%ADD12C,1.800*%',
            'D12*',
            'X45000Y5000D03*'
        ],
        'sample-F_Paste.gbr': [
            '%TF.FileFunction,Paste,Top*%',
            '%ADD12C,1.400*%',
            'D12*',
            'X45000Y5000D03*'
        ],
        'sample-F_Silkscreen.gbr': [
            '%TF.FileFunction,Legend,Top*%',
            '%ADD10C,0.200*%',
            'D10*',
            'X44000Y5000D02*',
            'X46000Y5000D01*'
        ],
        'sample-PTH-drl.gbr': [
            '%TF.FileFunction,Plated,1,2,PTH,Drill*%',
            '%ADD10C,0.300*%',
            '%ADD11C,0.900*%',
            'D10*',
            'X40000Y5000D03*',
            'D11*',
            'X45000Y5000D03*'
        ]
    }).map(
        ([name, commands]) =>
            GerberParser.parseArrayBuffer(
                name,
                new TextEncoder().encode(
                    ['%FSLAX33Y33*%', '%MOMM*%', ...commands, 'M02*'].join('\n')
                )
            ).pcb.fabrication.layers[0]
    )
)

/**
 * Returns what a click on the made-up board hits.
 * @param {number} x Point X.
 * @param {number} y Point Y.
 * @param {object} [options] Hit-test options.
 * @returns {string[]} Role and kind of every hit.
 */
function hitsAt(x, y, options = {}) {
    return PcbInteractionIndex.hitTestItems(
        PcbInteractionIndex.build(MADE_UP_BOARD),
        { x, y },
        options
    ).map(({ role, kind }) => `${role} ${kind}`)
}

test('A click does not hit hidden layers, named by id or by file', () => {
    const all = [
        'top-copper flash',
        'bottom-copper flash',
        'top-soldermask flash',
        'top-paste flash',
        'top-silkscreen line',
        'plated-drill drill'
    ]
    assert.deepEqual(hitsAt(45, 5), all)
    assert.deepEqual(hitsAt(45, 5, { hiddenLayers: [] }), all)
    assert.deepEqual(
        hitsAt(45, 5, {
            hiddenLayers: ['gerber-sample-f-cu-gbr', 'sample-PTH-drl.gbr']
        }),
        all.slice(1, -1)
    )
})

test('A click on chosen layers hits them even while they are hidden', () => {
    const options = {
        hiddenLayers: ['sample-F_Cu.gbr', 'sample-B_Cu.gbr'],
        layerId: 'gerber-sample-f-cu-gbr',
        layerIds: ['gerber-sample-f-cu-gbr']
    }

    assert.deepEqual(hitsAt(45, 5, { ...options, renderMode: 'separated' }), [
        'top-copper flash'
    ])
    assert.ok(
        !hitsAt(45, 5, { ...options, renderMode: 'composite' }).some((hit) =>
            hit.includes('copper')
        )
    )
})

test('A click does not hit hidden kinds of objects', () => {
    for (const [key, [x, y], kind] of [
        ['tracks', [5, 5], 'top-copper line'],
        ['tracks', [20, 10], 'top-copper arc'],
        ['zones', [33, 1], 'top-copper region'],
        ['vias', [40, 5], 'top-copper flash'],
        ['pads', [45, 5], 'top-copper flash'],
        ['holes', [45, 5], 'plated-drill drill'],
        ['solder-mask', [45, 5], 'top-soldermask flash'],
        ['solder-paste', [45, 5], 'top-paste flash'],
        ['silkscreen', [45, 5], 'top-silkscreen line']
    ]) {
        const shown = hitsAt(x, y)
        const rest = hitsAt(x, y, { hiddenObjects: [key] })
        assert.ok(shown.includes(kind), `${key} shown`)
        assert.ok(!rest.includes(kind), `${key} hidden`)
        assert.ok(rest.length >= shown.length - 2, `${key} alone`)
    }
})

test('A click hits lines and arcs, not the empty space of their bounds', () => {
    // The slanted track.
    assert.deepEqual(hitsAt(7, 7.1), ['top-copper line'])
    assert.deepEqual(hitsAt(9, 1), [])
    // The ring, all around and in its middle.
    for (const [x, y] of [
        [25, 5],
        [20, 10],
        [15, 5],
        [20, 0],
        [20 + 5 * Math.SQRT1_2, 5 - 5 * Math.SQRT1_2]
    ]) {
        assert.deepEqual(hitsAt(x, y), ['top-copper arc'])
    }
    assert.deepEqual(hitsAt(20, 5), [])
})

test('A click hits the whole area of flashed macros and blocks', () => {
    const layer = GerberParser.parseArrayBuffer(
        'sample-F_Cu.gbr',
        new TextEncoder().encode(
            [
                '%FSLAX33Y33*%',
                '%MOMM*%',
                '%AMBAR*21,1,6.0,1.0,0,0,0*%',
                '%ADD10BAR*%',
                '%ADD11C,1.000*%',
                '%ABD12*%',
                'D11*',
                'X3000Y0D03*',
                '%AB*%',
                'D10*',
                'X10000Y10000D03*',
                'D12*',
                'X20000Y10000D03*',
                'M02*'
            ].join('\n')
        )
    )
    const items = PcbInteractionIndex.build(layer)
    const hits = (x, y) =>
        PcbInteractionIndex.hitTestItems(items, { x, y }).length

    assert.equal(hits(12.9, 10), 1)
    assert.equal(hits(23, 10), 1)
    assert.equal(hits(20, 10), 0)
})
