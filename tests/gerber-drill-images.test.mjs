import assert from 'node:assert/strict'
import test from 'node:test'

import { GerberLayerRoleResolver, GerberParser } from '../src/legacy-parser.mjs'
import {
    GerberPcbSvgRenderer,
    PcbInteractionIndex
} from '../src/legacy-renderers.mjs'
import { PcbScene3dBuilder } from '../src/legacy-scene3d.mjs'
import { ProjectLoader } from '../src/project.mjs'

const PLATED = 'Plated,1,2,PTH,Mixed'
const NON_PLATED = 'NonPlated,1,2,NPTH,Mixed'

/**
 * Writes a file with Gerber commands in millimeters.
 * @param {string} fileFunction X2 file function, or an empty text.
 * @param {string[]} commands Apertures and drawing commands.
 * @returns {string} File.
 */
function gerber(fileFunction, commands) {
    return [
        ...(fileFunction ? [`%TF.FileFunction,${fileFunction}*%`] : []),
        '%FSLAX33Y33*%',
        '%MOMM*%',
        'G75*',
        ...commands,
        'M02*'
    ].join('\n')
}

/**
 * Writes an Excellon file in millimeters.
 * @param {string} fileFunction X2 file function, or an empty text.
 * @param {string[]} tools Tool definitions.
 * @param {string[]} commands Drill commands.
 * @returns {string} File.
 */
function excellon(fileFunction, tools, commands) {
    return [
        'M48',
        ...(fileFunction ? [`; #@! TF.FileFunction,${fileFunction}`] : []),
        'FMAT,2',
        'METRIC',
        ...tools,
        '%',
        'G90',
        'G05',
        ...commands,
        'M30'
    ].join('\n')
}

/**
 * Reads the only layer of a file.
 * @param {string} name File name.
 * @param {string} text File.
 * @returns {object} Layer.
 */
function layerOf(name, text) {
    return GerberParser.parseArrayBuffer(name, new TextEncoder().encode(text))
        .pcb.fabrication.layers[0]
}

/**
 * Returns the holes of a layer without the tools that only Excellon names.
 * Slots start at their lower or left end.
 * @param {object} layer Layer.
 * @returns {object[]} Holes in a fixed order.
 */
function holesOf(layer) {
    return layer.drills
        .map(({ tool: _tool, ...hole }) =>
            hole.type === 'slot' &&
            (hole.x1 > hole.x2 || (hole.x1 === hole.x2 && hole.y1 > hole.y2))
                ? {
                      ...hole,
                      x1: hole.x2,
                      y1: hole.y2,
                      x2: hole.x1,
                      y2: hole.y1
                  }
                : hole
        )
        .sort(
            (a, b) => a.diameter - b.diameter || (a.x ?? a.x1) - (b.x ?? b.x1)
        )
}

const BOARD = {
    'sample-F_Cu.gbr': gerber('Copper,L1,Top', [
        '%ADD10C,1.600*%',
        'D10*',
        'X4000Y5000D03*',
        '%ADD11C,0.600*%',
        'D11*',
        'X9000Y5000D03*'
    ]),
    'sample-Edge_Cuts.gbr': gerber('Profile,NP', [
        '%ADD10C,0.100*%',
        'D10*',
        'X0Y0D02*',
        'X20000Y0D01*',
        'X20000Y10000D01*',
        'X0Y10000D01*',
        'X0Y0D01*'
    ])
}
const GERBER_DRILLS = {
    'sample-PTH-drl.gbr': gerber(PLATED, [
        '%ADD10C,0.300*%',
        '%ADD11C,0.900*%',
        '%ADD12C,0.800*%',
        'D10*',
        'X9000Y5000D03*',
        'D11*',
        'X4000Y5000D03*',
        'D12*',
        'X12000Y3000D02*',
        'X12000Y4500D01*'
    ]),
    'sample-NPTH-drl.gbr': gerber(NON_PLATED, [
        '%ADD10C,1.000*%',
        'D10*',
        'X15000Y7000D02*',
        'X17000Y7000D01*',
        'X3000Y8000D03*'
    ])
}
const EXCELLON_DRILLS = {
    'sample-PTH.drl': excellon(
        PLATED,
        ['T1C0.300', 'T2C0.800', 'T3C0.900'],
        ['T1', 'X9.0Y5.0', 'T3', 'X4.0Y5.0', 'T2', 'X12.0Y3.0G85X12.0Y4.5']
    ),
    'sample-NPTH.drl': excellon(
        NON_PLATED,
        ['T1C1.000'],
        ['T1', 'X3.0Y8.0', 'X15.0Y7.0G85X17.0Y7.0']
    )
}

test('Drill files give the same holes in the Gerber and the Excellon format', () => {
    const [fromGerber, fromExcellon] = [GERBER_DRILLS, EXCELLON_DRILLS].map(
        (files) =>
            Object.entries(files).map(([name, text]) => layerOf(name, text))
    )

    assert.deepEqual(fromGerber.map(holesOf), fromExcellon.map(holesOf))
    assert.deepEqual(holesOf(fromGerber[0]), [
        { x: 9, y: 5, diameter: 0.3, plated: true },
        {
            type: 'slot',
            x1: 12,
            y1: 3,
            x2: 12,
            y2: 4.5,
            diameter: 0.8,
            plated: true
        },
        { x: 4, y: 5, diameter: 0.9, plated: true }
    ])
    for (const [index, layer] of fromGerber.entries()) {
        const { role, side, bounds } = fromExcellon[index]
        assert.deepEqual(
            [layer.role, layer.side, layer.bounds, layer.isDocumentation],
            [role, side, bounds, false]
        )
        assert.deepEqual(layer.primitives, [])
    }
})

test('Boards look the same with drill files in both formats', async () => {
    const load = async (drills) => {
        const files = Object.entries({ ...BOARD, ...drills })
        const { documents } = await ProjectLoader.load(
            files.map(([name, text]) => ({
                name,
                data: new TextEncoder().encode(text)
            })),
            { extensions: 'full' }
        )
        return documents[0]
    }
    const holes = ({ model }) =>
        model
            .filter(({ type }) => /hole/u.test(type))
            .map((row) =>
                [
                    row.type,
                    row.x,
                    row.y,
                    row.hole_diameter,
                    row.hole_width,
                    row.hole_height
                ].join(' ')
            )
            .sort()
    const native = (document) => document.extensions.gerber.native
    const drawing = (document) => {
        const markup = GerberPcbSvgRenderer.render(native(document))
        return {
            viewBox: /viewBox="[^"]+"/u.exec(markup)[0],
            vias: markup.match(/ pcb-via /gu).length,
            holes: markup.match(/class="gerber-drill /gu).length
        }
    }
    const scene = (document) =>
        PcbScene3dBuilder.build(native(document))
            .pads.map((pad) => [pad.x, pad.y, pad.holeDiameter].join(' '))
            .sort()

    const fromGerber = await load(GERBER_DRILLS)
    const fromExcellon = await load(EXCELLON_DRILLS)

    assert.equal(holes(fromGerber).length, 5)
    assert.deepEqual(holes(fromGerber), holes(fromExcellon))
    assert.deepEqual(drawing(fromGerber), drawing(fromExcellon))
    assert.deepEqual(scene(fromGerber), scene(fromExcellon))
    assert.ok(!fromGerber.model.some(({ type }) => /note/u.test(type)))
})

test('A drill file states its plating, whatever its name says', () => {
    const drill = (role, plated) => ({
        role,
        side: 'both',
        isDrill: true,
        isDocumentation: false,
        plated
    })
    const hole = ['%ADD10C,1.000*%', 'D10*', 'X0Y0D03*']
    const tool = [['T1C1.000'], ['T1', 'X0Y0']]
    for (const [name, text, expected] of [
        ['a.gbr', gerber(PLATED, hole), drill('plated-drill', true)],
        ['b.gbr', gerber(NON_PLATED, hole), drill('nonplated-drill', false)],
        [
            'c.gbr',
            gerber('Plated,1,2,Blind,Drill', hole),
            drill('plated-drill', true)
        ],
        [
            'd.drl',
            excellon(NON_PLATED, ...tool),
            drill('nonplated-drill', false)
        ],
        ['e-NPTH.drl', excellon(PLATED, ...tool), drill('plated-drill', true)],
        // Without a clear statement, the name decides.
        [
            'f-NPTH.drl',
            excellon('MixedPlating,1,2', ...tool),
            drill('nonplated-drill', false)
        ],
        ['g.drl', gerber('', hole), drill('plated-drill', true)]
    ]) {
        assert.deepEqual(
            GerberLayerRoleResolver.resolve(name, text),
            expected,
            name
        )
        assert.deepEqual(
            layerOf(name, text).drills.map(({ x, y, diameter, plated }) => ({
                x,
                y,
                diameter,
                plated
            })),
            [{ x: 0, y: 0, diameter: 1, plated: expected.plated }],
            name
        )
    }
})

test('A drill map stays a drawing', () => {
    const map = ['%ADD10C,0.100*%', 'D10*', 'X0Y0D02*', 'X5000Y5000D01*']
    for (const name of ['sample-PTH-drl_map.gbr', 'sample-NPTH-legend.gbr']) {
        const layer = layerOf(name, gerber('Drillmap', map))
        assert.equal(layer.role, 'drill-map', name)
        assert.equal(layer.isDocumentation, true, name)
        assert.equal(layer.primitives.length, 1, name)
        assert.deepEqual(layer.drills, [], name)
    }
})

/**
 * Reads the holes of a drill file in the Gerber format.
 * @param {string[]} commands Apertures and drawing commands.
 * @returns {object[]} Holes.
 */
function holesFrom(commands) {
    return layerOf('sample-drl.gbr', gerber(PLATED, commands)).drills
}

test('Every way of a round tool is a slot', () => {
    const slot = (x1, y1, x2, y2, diameter) => ({
        type: 'slot',
        x1,
        y1,
        x2,
        y2,
        diameter,
        plated: true
    })
    // A way with a corner.
    assert.deepEqual(
        holesFrom([
            '%ADD10C,1.000*%',
            'D10*',
            'X0Y0D02*',
            'X5000Y0D01*',
            'X5000Y3000D01*'
        ]),
        [slot(0, 0, 5, 0, 1), slot(5, 0, 5, 3, 1)]
    )
    // A way that ends where it starts.
    assert.deepEqual(
        holesFrom(['%ADD10C,1.000*%', 'D10*', 'X2000Y1000D02*', 'D01*']),
        [{ x: 2, y: 1, diameter: 1, plated: true }]
    )
    // Oval apertures: wide, high, round, and turned by 90 degrees.
    assert.deepEqual(
        holesFrom([
            '%ADD10O,3.000X1.000*%',
            '%ADD11O,1.000X3.000*%',
            '%ADD12O,1.000X1.000*%',
            'D10*',
            'X0Y0D03*',
            'D11*',
            'X10000Y0D03*',
            'D12*',
            'X20000Y0D03*',
            'D10*',
            '%LR90*%',
            'X30000Y0D03*'
        ]),
        [
            slot(-1, 0, 1, 0, 1),
            slot(10, -1, 10, 1, 1),
            { x: 20, y: 0, diameter: 1, plated: true },
            slot(30, -1, 30, 1, 1)
        ]
    )
})

test('A slot along an arc follows it', () => {
    const slots = holesFrom([
        '%ADD10C,0.500*%',
        'D10*',
        'X10000Y0D02*',
        'G03*',
        'X0Y10000I-10000J0D01*'
    ])

    assert.deepEqual([slots[0].x1, slots[0].y1], [10, 0])
    assert.deepEqual([slots.at(-1).x2, slots.at(-1).y2], [0, 10])
    for (const [index, slot] of slots.entries()) {
        assert.equal(slot.type, 'slot')
        assert.equal(slot.diameter, 0.5)
        if (index) {
            assert.deepEqual(
                [slot.x1, slot.y1],
                [slots[index - 1].x2, slots[index - 1].y2]
            )
        }
        const middle = Math.hypot(slot.x1 + slot.x2, slot.y1 + slot.y2) / 2
        assert.ok(Math.abs(middle - 10) < 0.02)
    }
})

test('Holes of blocks and repeated holes lie where the file puts them', () => {
    const block = [
        '%ADD10C,0.500*%',
        '%ABD20*%',
        'D10*',
        'X1000Y0D03*',
        'X0Y0D02*',
        'X0Y2000D01*',
        '%AB*%',
        'D20*'
    ]
    assert.deepEqual(
        holesFrom([
            ...block,
            '%LR90*%',
            '%LS2*%',
            'X10000Y10000D03*',
            '%LR0*%',
            '%LS1*%',
            '%LMX*%',
            'X20000Y0D03*'
        ]),
        [
            { x: 10, y: 12, diameter: 1, plated: true },
            {
                type: 'slot',
                x1: 10,
                y1: 10,
                x2: 6,
                y2: 10,
                diameter: 1,
                plated: true
            },
            { x: 19, y: 0, diameter: 0.5, plated: true },
            {
                type: 'slot',
                x1: 20,
                y1: 0,
                x2: 20,
                y2: 2,
                diameter: 0.5,
                plated: true
            }
        ]
    )
    assert.deepEqual(
        holesFrom([
            '%ADD10C,0.500*%',
            'D10*',
            '%SRX2Y2I5J3*%',
            'X0Y0D03*',
            '%SR*%'
        ]).map(({ x, y }) => [x, y]),
        [
            [0, 0],
            [5, 0],
            [0, 3],
            [5, 3]
        ]
    )
})

test('Areas that no round tool leaves in one go stay shapes', () => {
    const layer = layerOf(
        'sample-drl.gbr',
        gerber(NON_PLATED, [
            '%ADD10R,3.000X2.000*%',
            '%ADD11C,1.000X0.500*%',
            '%ADD12C,1.000*%',
            '%ABD20*%',
            'D10*',
            'X0Y0D03*',
            'D12*',
            'X5000Y0D03*',
            '%AB*%',
            'D10*',
            'X0Y0D03*',
            'D11*',
            'X10000Y0D03*',
            'D20*',
            'X20000Y0D03*',
            '%LPC*%',
            'D12*',
            'X0Y0D03*'
        ])
    )

    assert.deepEqual(
        layer.primitives.map(({ shape, polarity }) => [shape, polarity]),
        [
            ['rect', 'dark'],
            ['circle', 'dark'],
            ['block', 'dark'],
            ['circle', 'clear']
        ]
    )
    assert.deepEqual(
        layer.primitives[2].primitives.map(({ shape }) => shape),
        ['rect']
    )
    assert.deepEqual(layer.drills, [
        { x: 25, y: 0, diameter: 1, plated: false }
    ])
    // They look like holes and belong to them, though.
    const document = GerberParser.fromLayers('sample', [layer])
    assert.match(
        GerberPcbSvgRenderer.render(document),
        /<rect class="[^"]*gerber-flash[^"]* pcb-pad-drill/u
    )
    const items = PcbInteractionIndex.build(document)
    const hits = (options) =>
        PcbInteractionIndex.hitTestItems(items, { x: 0, y: 0 }, options)
    assert.ok(hits({}).length > 0)
    assert.equal(hits({ hiddenObjects: ['holes'] }).length, 0)
})

test('A slot is drawn as wide as its tool', () => {
    const markup = GerberPcbSvgRenderer.render(
        GerberParser.fromLayers(
            'sample',
            Object.entries(EXCELLON_DRILLS).map(([name, text]) =>
                layerOf(name, text)
            )
        )
    )

    const slots = [
        ...markup.matchAll(
            /<line class="([^"]*)"[^>]* stroke-width="([^"]*)"/gu
        )
    ]
    assert.deepEqual(
        slots.map(([, , width]) => width),
        ['0.8', '1']
    )

    // A width in the style sheet would win over the one of the slot.
    const slotClasses = slots[0][1].split(' ')
    const meetsSlot = (selector) => {
        const [type, ...classes] = selector.split(' ').at(-1).split('.')
        return (
            ['', 'line'].includes(type) &&
            classes.every((name) => slotClasses.includes(name))
        )
    }
    const rules = [...markup.matchAll(/([^{}<>]+)\{([^{}]*)\}/gu)]
    const meeting = rules.filter(([, selectors]) =>
        selectors.split(',').some(meetsSlot)
    )
    assert.ok(meeting.length > 0)
    for (const [rule] of meeting) {
        assert.doesNotMatch(rule, /stroke-width|vector-effect/u)
    }
})
