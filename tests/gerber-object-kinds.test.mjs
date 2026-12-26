import assert from 'node:assert/strict'
import test from 'node:test'

import {
    GerberPcbSvgRenderer,
    PcbInteractionIndex
} from '../src/legacy-renderers.mjs'
import { ProjectLoader } from '../src/project.mjs'
import { GerberFiles } from './helpers/GerberFiles.mjs'

/** Class of the drawn shapes and field of the rows by the kind of an object. */
const KINDS = {
    tracks: { name: 'pcb-track', type: 'pcb_trace', stated: 'track' },
    zones: { name: 'pcb-region', type: 'pcb_copper_pour', stated: 'zone' },
    vias: { name: 'pcb-via', type: '', stated: 'via' },
    pads: { name: 'pcb-pad', type: 'pcb_smtpad', stated: 'pad' }
}

/**
 * Copper shapes with their kind, their middle, and what the solder mask leaves
 * bare of them.
 * @type {{ kind: keyof typeof KINDS, x: number, bare: 'all' | 'half' | 'none', commands: (x: number) => string[] }[]}
 */
const COPPER = [
    ...['none', 'half', 'all'].flatMap((bare, index) => [
        {
            kind: 'tracks',
            x: 5 + index * 50,
            bare,
            commands: (x) => [
                'D10*',
                GerberFiles.at(x - 2, 5) + 'D02*',
                GerberFiles.at(x + 2, 5) + 'D01*'
            ]
        },
        {
            kind: 'zones',
            x: 15 + index * 50,
            bare,
            commands: (x) => [
                'G36*',
                GerberFiles.at(x - 2, 3) + 'D02*',
                GerberFiles.at(x + 2, 3) + 'D01*',
                GerberFiles.at(x + 2, 7) + 'D01*',
                GerberFiles.at(x - 2, 7) + 'D01*',
                GerberFiles.at(x - 2, 3) + 'D01*',
                'G37*'
            ]
        },
        {
            kind: 'vias',
            x: 25 + index * 50,
            bare,
            commands: (x) => ['D11*', GerberFiles.at(x, 5) + 'D03*']
        },
        {
            kind: 'pads',
            x: 35 + index * 50,
            bare,
            commands: (x) => ['D12*', GerberFiles.at(x, 5) + 'D03*']
        },
        {
            kind: 'pads',
            x: 45 + index * 50,
            bare,
            commands: (x) => ['D13*', GerberFiles.at(x, 5) + 'D03*']
        }
    ]),
    // Rings around larger holes, and small copper without a hole, are pads.
    {
        kind: 'pads',
        x: 155,
        bare: 'none',
        commands: (x) => ['D14*', GerberFiles.at(x, 5) + 'D03*']
    },
    {
        kind: 'pads',
        x: 165,
        bare: 'none',
        commands: (x) => ['D11*', GerberFiles.at(x, 5) + 'D03*']
    }
]

/** Middles of the small holes, which vias have. */
const VIAS = COPPER.filter(({ kind }) => kind === 'vias').map(({ x }) => x)

/**
 * Draws the copper of the made-up board.
 * @returns {string} File.
 */
const copper = () =>
    GerberFiles.gerber('Copper,L1,Top', [
        GerberFiles.roundRectMacro,
        '%ADD10C,0.300*%',
        '%ADD11C,0.600*%',
        '%ADD12R,2.000X1.000*%',
        GerberFiles.roundRect(13, { width: 2, height: 1, radius: 0.2 }),
        '%ADD14C,1.800*%',
        ...COPPER.flatMap(({ x, commands }) => commands(x))
    ])

/**
 * Draws the openings of the solder mask, and a line that is one as well.
 * @param {string} fileFunction X2 file function, or an empty text.
 * @returns {string} File.
 */
const mask = (fileFunction) =>
    GerberFiles.gerber(fileFunction, [
        '%ADD20R,6.000X6.000*%',
        '%ADD21C,0.500*%',
        'D20*',
        ...COPPER.filter(({ bare }) => bare !== 'none').map(
            ({ x, bare }) =>
                GerberFiles.at(bare === 'half' ? x + 3 : x, 5) + 'D03*'
        ),
        'D21*',
        GerberFiles.at(155, 15) + 'D02*',
        GerberFiles.at(159, 15) + 'D01*'
    ])

/**
 * Draws a flashed and a drawn area of solder paste.
 * @param {string} fileFunction X2 file function, or an empty text.
 * @returns {string} File.
 */
const paste = (fileFunction) =>
    GerberFiles.gerber(fileFunction, [
        '%ADD30R,1.000X1.000*%',
        '%ADD31C,0.500*%',
        'D30*',
        GerberFiles.at(35, 5) + 'D03*',
        'D31*',
        GerberFiles.at(145, 15) + 'D02*',
        GerberFiles.at(149, 15) + 'D01*'
    ])

/**
 * Draws one line.
 * @param {string} fileFunction X2 file function, or an empty text.
 * @param {number} y Y in millimeters.
 * @returns {string} File.
 */
const line = (fileFunction, y) =>
    GerberFiles.gerber(fileFunction, [
        '%ADD40C,0.200*%',
        'D40*',
        GerberFiles.at(0, y) + 'D02*',
        GerberFiles.at(170, y) + 'D01*'
    ])

/**
 * Loads a package.
 * @param {Record<string, string>} files Files by name.
 * @returns {{ rows: Record<string, any>[], native: Record<string, any> }} CircuitJSON rows and native document.
 */
function load(files) {
    const {
        documents: [{ model, extensions }]
    } = ProjectLoader.load(
        Object.entries(files).map(([name, data]) => ({ name, data })),
        { extensions: ['gerber.native-model'] }
    )
    return { rows: model, native: extensions.gerber.native }
}

/**
 * Loads the made-up board with its copper, holes, and solder mask.
 * @returns {ReturnType<typeof load>}
 */
const loadBoard = () =>
    load({
        'made-F_Cu.gbr': copper(),
        'made-F_Mask.gbr': mask('Soldermask,Top'),
        'made-PTH.drl': GerberFiles.excellon(
            'Plated,1,2,PTH',
            ['T1C0.300', 'T2C1.000'],
            ['T1', ...VIAS.map((x) => `X${x}.0Y5.0`), 'T2', 'X155.0Y5.0']
        )
    })

test('rows of copper tell what they are when their type does not', () => {
    const { rows } = loadBoard()

    COPPER.forEach(({ kind, x, bare }, index) => {
        const own = rows.filter((row) =>
            /^gerber_[a-z]+_0_(\d+)(?:_\d+)?$/u
                .exec(row[row.type + '_id'] ?? '')
                ?.slice(1)
                .includes(String(index))
        )
        assert.ok(own.length, `${kind} at ${x}`)
        // Both parts of copper that the mask covers in part are areas.
        assert.equal(own.length, bare === 'half' ? 2 : 1, `${kind} at ${x}`)
        for (const row of own) {
            assert.equal(
                row.source_type,
                row.type === KINDS[kind].type ? undefined : KINDS[kind].stated,
                `${row.type} for ${kind} at ${x}`
            )
        }
    })
})

test('the drawing and clicks take the same shapes for tracks, vias, and pads', () => {
    const { native } = loadBoard()
    const classes = [
        ...GerberPcbSvgRenderer.render(native).matchAll(
            /class="gerber-primitive [^"]*?(pcb-(?:track|region|via|pad))\b/gu
        )
    ].map(([, name]) => name)
    const items = PcbInteractionIndex.build(native)

    assert.deepEqual(
        classes,
        COPPER.map(({ kind }) => KINDS[kind].name)
    )
    for (const { kind, x } of COPPER) {
        for (const hidden of Object.keys(KINDS)) {
            const hits = PcbInteractionIndex.hitTestItems(
                items,
                { x, y: 5 },
                { tolerance: 0.01, hiddenObjects: [hidden, 'holes'] }
            )
            assert.equal(
                hits.some(({ role }) => role === 'top-copper'),
                hidden !== kind,
                `${kind} at ${x} without ${hidden}`
            )
        }
    }
})

test('notes tell whether they lie on the solder mask or the solder paste', () => {
    // Files of older programs have nothing but their names.
    for (const [maskFunction, pasteFunction] of [
        ['Soldermask,Top', 'Paste,Top'],
        ['', '']
    ]) {
        const { rows } = load({
            'made.gts': mask(maskFunction),
            'made.gtp': paste(pasteFunction),
            'made.gbs': mask(maskFunction.replace('Top', 'Bot')),
            'made-F_Fab.gbr': line('', 5)
        })
        const notes = rows.filter(({ type }) => type.startsWith('pcb_note_'))
        const layersOf = (index) => [
            ...new Set(
                notes
                    .filter((row) =>
                        row[row.type + '_id'].startsWith(
                            `gerber_note_${index}_`
                        )
                    )
                    .map(({ source_layer }) => source_layer)
            )
        ]

        assert.deepEqual(layersOf(0), ['F.Mask'])
        assert.deepEqual(layersOf(1), ['F.Paste'])
        assert.deepEqual(layersOf(2), ['B.Mask'])
        assert.deepEqual(layersOf(3), [undefined])
    }
})

test('composed images of the solder mask name their layer as well', () => {
    const { rows } = load({
        'made-B_Mask.gbr': GerberFiles.gerber('Soldermask,Bot', [
            '%ADD20R,6.000X6.000*%',
            '%ADD21C,1.000*%',
            'D20*',
            GerberFiles.at(5, 5) + 'D03*',
            '%LPC*%',
            'D21*',
            GerberFiles.at(5, 5) + 'D03*'
        ])
    })
    const notes = rows.filter(({ type }) => type === 'pcb_note_path')

    assert.equal(notes.length, 2)
    assert.ok(notes.every(({ source_layer }) => source_layer === 'B.Mask'))
})

test('the outline and drawings for the fabrication have switches of their own', () => {
    const { native } = load({
        'made-Edge_Cuts.gbr': line('Profile,NP', 5),
        'made-F_Fab.gbr': line('AssemblyDrawing,Top', 15),
        'made-In1_Cu.gbr': line('Copper,L2,Inr', 25)
    })
    const items = PcbInteractionIndex.build(native)
    const roles = (y, hiddenObjects) =>
        PcbInteractionIndex.hitTestItems(items, { x: 20, y }, { hiddenObjects })
            .length

    assert.deepEqual([roles(5, []), roles(5, ['page'])], [1, 0])
    assert.deepEqual([roles(15, []), roles(15, ['fabrication'])], [1, 0])
    // Copper between both sides is no drawing for the fabrication.
    assert.deepEqual([roles(25, []), roles(25, ['fabrication'])], [1, 1])
})
