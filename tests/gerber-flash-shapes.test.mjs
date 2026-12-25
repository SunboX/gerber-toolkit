import assert from 'node:assert/strict'
import test from 'node:test'
import { GerberCircuitJsonCopperImageProjector } from '../src/convergence/GerberCircuitJsonCopperImageProjector.mjs'
import { GerberCircuitJsonMacroImages } from '../src/convergence/GerberCircuitJsonMacroImages.mjs'
import { GerberParser } from '../src/legacy-parser.mjs'
import {
    GerberPcbSvgRenderer,
    PcbInteractionIndex
} from '../src/legacy-renderers.mjs'
import { SvgAreas } from './helpers/SvgAreas.mjs'
import { SvgPaths } from './helpers/SvgPaths.mjs'

/** Place of all flashes, away from the origin of the board. */
const PLACE = [20, 10]

/**
 * Flashes with points relative to their place that the specification of the
 * format counts to them, and points beside them.
 */
const FLASHES = [
    {
        name: 'A line of a macro ends at its two points',
        macro: ['20,1,1.4,-1,0,1,0,0'],
        inside: [
            [0.95, 0.65],
            [-0.95, -0.65]
        ],
        outside: [
            [1.1, 0],
            [-1.1, 0],
            [0, 0.75]
        ]
    },
    {
        name: 'A rectangle turns around the origin of its macro',
        macro: ['21,1,3,0.8,1,0.6,90'],
        inside: [
            [-0.6, 2.4],
            [-0.25, -0.4]
        ],
        outside: [
            [1, 0.6],
            [1, 2],
            [2.4, 0.6]
        ]
    },
    {
        name: 'A circle turns around the origin of its macro',
        macro: ['1,1,1,1.5,0,90'],
        inside: [
            [0, 1.5],
            [0.4, 1.6]
        ],
        outside: [
            [1.5, 0],
            [0, 0.9]
        ]
    },
    {
        name: 'A regular polygon turns around the origin of its macro',
        macro: ['5,1,3,1.5,0,1,90'],
        inside: [
            [0, 1.95],
            [0.35, 1.27]
        ],
        outside: [
            [1.5, 0],
            [0.3, 1.8]
        ]
    },
    {
        name: 'An outline turns around the origin of its macro',
        macro: ['4,1,3,1,-1,1,1,2,1,1,-1,90'],
        inside: [[-0.9, 1.4]],
        outside: [
            [1.2, 0.8],
            [0.9, 1.4]
        ]
    },
    {
        name: 'A thermal pad is a ring with four gaps',
        macro: ['7,0,0,3,2,0.5,0'],
        inside: [
            [0.9, 0.9],
            [-0.9, 0.9],
            [-0.9, -0.9],
            [0.9, -0.9]
        ],
        outside: [
            [0, 0],
            [0.6, 0.6],
            [1.25, 0],
            [0, -1.25]
        ]
    },
    {
        name: 'The gaps of a thermal pad turn with it',
        macro: ['7,0,0,3,2,0.5,45'],
        inside: [
            [1.25, 0],
            [0, -1.25]
        ],
        outside: [
            [0, 0],
            [0.9, 0.9]
        ]
    },
    {
        name: 'A target mark has rings and a cross',
        macro: ['6,0,0,3.4,0.25,0.25,3,0.15,4,0'],
        inside: [
            [1.9, 0],
            [0, -1.9],
            [1.11, 1.11],
            [0.76, 0.76],
            [0.4, 0.4]
        ],
        outside: [
            [0.25, 0.25],
            [0.58, 0.58],
            [0.93, 0.93],
            [1.4, 1.4]
        ]
    },
    {
        name: 'A target mark without a width of its cross has none',
        macro: ['6,0,0,3,0.5,0.25,1,0,5,0'],
        inside: [[1.25, 0]],
        outside: [
            [0, 0],
            [0.5, 0],
            [2, 0]
        ]
    },
    {
        name: 'A target mark does not grow beyond its outer ring',
        macro: ['6,0,0,2,0.1,-0.3,3,0.1,2,0'],
        inside: [
            [0.95, 0],
            [0.69, 0.69]
        ],
        outside: [
            [1.2, 0],
            [0, -1.5],
            [0.4, 0.4]
        ]
    },
    {
        name: 'A cleared part is a hole of its macro',
        macro: ['1,1,3,0,0', '1,0,1.6,0,0'],
        inside: [
            [1.15, 0],
            [0, -1.15]
        ],
        outside: [
            [0, 0],
            [0.5, 0.5]
        ]
    },
    {
        name: 'A cleared part leaves the later parts of its macro alone',
        macro: ['1,0,9,0,0', '21,1,3,2,0,0,0', '1,0,1.6,0,0', '1,1,0.8,0,0'],
        inside: [
            [0, 0],
            [1.2, 0.8]
        ],
        outside: [
            [0.6, 0],
            [0, -0.6]
        ]
    },
    {
        name: 'Macros of old files may have lines with the code 2',
        macro: ['2,1,0.6,0,-1,0,1,90'],
        inside: [
            [0.9, 0.2],
            [-0.9, -0.2]
        ],
        outside: [
            [1.1, 0],
            [0, 0.9]
        ]
    },
    {
        name: 'Macros of old files may state the lower left corner of a rectangle',
        macro: ['22,1,2,1,0.5,0.2,90'],
        inside: [
            [-0.3, 0.6],
            [-1.1, 2.4]
        ],
        outside: [
            [0.6, 0.3],
            [-0.1, 0.6],
            [-0.3, 2.6]
        ]
    },
    {
        name: 'An oval aperture that is as wide as high is round',
        aperture: 'O,2X2X0.8',
        inside: [
            [0.9, 0],
            [0.6, 0.6]
        ],
        outside: [
            [0, 0],
            [0.8, 0.8]
        ]
    },
    ...[
        ['round', 'C,3X1.2', [1.3, 0], [1.6, 0]],
        ['rectangular', 'R,3X2X1.2', [1.4, 0.9], [1.6, 0]],
        ['oval', 'O,3X2X1.2', [1.4, 0], [1.4, 0.9]],
        ['polygonal', 'P,3X6X0X1.2', [1.4, 0], [1.4, 0.4]]
    ].map(([kind, aperture, inside, outside]) => ({
        name: `The hole of a ${kind} aperture stays open`,
        aperture,
        inside: [inside, [0, 0.8]],
        outside: [outside, [0, 0], [0.5, 0]]
    })),
    ...[
        ['rectangle', 'R,3X1', [1.4, 0.4], [1.4, 0.6]],
        ['oval', 'O,3X1', [1.4, 0], [1.45, 0.45]],
        ['rectangle with a hole', 'R,3X1X0.4', [1.4, 0.4], [0, 0]]
    ].flatMap(([kind, aperture, inside, outside]) => [
        {
            name: `A mirrored ${kind} stays at its place`,
            transform: ['%LMXY*%'],
            aperture,
            inside: [inside],
            outside: [outside]
        },
        {
            name: `A scaled ${kind} stays at its place`,
            transform: ['%LS2*%'],
            aperture,
            inside: [inside.map((value) => value * 2)],
            outside: [outside.map((value) => value * 2)]
        },
        {
            name: `A turned ${kind} turns around its middle`,
            transform: ['%LMX*%', '%LR90*%'],
            aperture,
            inside: [[-inside[1], inside[0]]],
            outside: [[-outside[1], outside[0]]]
        }
    ]),
    {
        name: 'A polygon is mirrored before it is turned',
        transform: ['%LMX*%', '%LR90*%'],
        aperture: 'P,3X3',
        inside: [[0, -1.4]],
        outside: [
            [0, 1.4],
            [-1.4, 0]
        ]
    },
    {
        name: 'A macro is mirrored before it is turned and scaled',
        transform: ['%LMX*%', '%LR90*%', '%LS2*%'],
        macro: ['21,1,1,0.4,1,0.5,0'],
        inside: [[-1, -2.9]],
        outside: [
            [1, 2],
            [-1, 2],
            [-0.5, -1]
        ]
    }
]

/**
 * Reads a copper layer with four decimals in its coordinates.
 * @param {string[]} rows Commands of the layer.
 * @returns {object} Document of the layer.
 */
function readCopper(rows) {
    const source = [
        '%TF.FileFunction,Copper,L1,Top*%',
        '%FSLAX44Y44*%',
        '%MOMM*%',
        ...rows,
        'M02*'
    ].join('\n')
    return GerberParser.parseArrayBuffer(
        'synthetic-F_Cu.gtl',
        new TextEncoder().encode(source)
    )
}

/**
 * Reads a copper layer with one flash.
 * @param {object} flash Flash of the list above.
 * @returns {object} Document of the layer.
 */
function layerWith({ macro, aperture, transform = [] }) {
    const [x, y] = PLACE.map((value) => value * 10000)
    return readCopper([
        ...(macro ? [`%AMPART*${macro.join('*')}*%`] : []),
        `%ADD10${aperture || 'PART'}*%`,
        ...transform,
        'D10*',
        `X${x}Y${y}D03*`
    ])
}

/**
 * Tells whether an image covers a point.
 * @param {number[][][][]} image Polygons with their holes.
 * @param {number[]} point Point.
 * @returns {boolean}
 */
function imageCovers(image, [x, y]) {
    const crossings = image.flat().flatMap((ring) =>
        ring.slice(1).filter(([x1, y1], index) => {
            const [x2, y2] = ring[index]
            return (
                y1 > y !== y2 > y && x < ((x2 - x1) * (y - y1)) / (y2 - y1) + x1
            )
        })
    )
    return crossings.length % 2 === 1
}

/**
 * Returns the points that a flash should cover but does not, and the points
 * beside it that it covers.
 * @param {object} flash Flash of the list above.
 * @param {(point: number[]) => boolean} covers Tells whether a point is covered.
 * @returns {{ missing: number[][], extra: number[][] }}
 */
function faults({ inside, outside }, covers) {
    const isCovered = ([x, y]) => covers([PLACE[0] + x, PLACE[1] + y])
    return {
        missing: inside.filter((point) => !isCovered(point)),
        extra: outside.filter(isCovered)
    }
}

for (const flash of FLASHES) {
    test(`${flash.name} in drawings and exports`, () => {
        const document = layerWith(flash)
        const drawing = new SvgAreas(GerberPcbSvgRenderer.render(document))
        const shapes = drawing.find('.gerber-flash')
        const [primitive] = document.pcb.fabrication.layers[0].primitives
        const image =
            GerberCircuitJsonCopperImageProjector.primitiveGeometry(primitive)

        assert.equal(shapes.length, 1)
        assert.notEqual(shapes[0].tag, 'g', 'one shape has one color')
        assert.deepEqual(
            {
                drawing: faults(flash, (point) =>
                    drawing.covers(shapes[0], point)
                ),
                export: faults(flash, (point) => imageCovers(image, point))
            },
            {
                drawing: { missing: [], extra: [] },
                export: { missing: [], extra: [] }
            }
        )
    })
}

test('Round parts of a macro are drawn with arcs', () => {
    const radius = 0.4
    const document = layerWith({
        macro: [
            '21,1,3,1.2,0,0,20',
            '21,1,2.2,2,0,0,20',
            ...[
                [1.1, 0.6],
                [-1.1, 0.6],
                [-1.1, -0.6],
                [1.1, -0.6]
            ].map(([x, y]) => `1,1,${2 * radius},${x},${y},20`)
        ]
    })
    const [shape] = new SvgAreas(GerberPcbSvgRenderer.render(document)).find(
        '.gerber-flash-macro'
    )
    const data = shape.attributes.get('d')
    const angle = (20 * Math.PI) / 180
    const corner = Array.from({ length: 91 }, (_, step) => {
        const turned = angle + (step * Math.PI) / 180
        return [
            1.1 * Math.cos(angle) - 0.6 * Math.sin(angle),
            1.1 * Math.sin(angle) + 0.6 * Math.cos(angle)
        ].map(
            (middle, axis) =>
                middle + radius * (axis ? Math.sin(turned) : Math.cos(turned))
        )
    })

    assert.equal(data.match(/A/gu).length, 4)
    assert.equal(data.match(/M/gu).length, 1)
    assert.equal(
        SvgPaths.deviation(corner, SvgPaths.points(data)) < 0.004,
        true
    )
})

test('Pads of one aperture share their image, whatever their nets are', () => {
    const document = readCopper([
        '%ADD10C,1.5X0.8*%',
        'D10*',
        ...[1, 2].flatMap((number) => [
            `%TO.N,NET${number}*%`,
            `%TO.P,U${number},1*%`,
            `X${number}0000Y0D03*`
        ])
    ])
    const [first, second] = GerberCircuitJsonMacroImages.during(() =>
        document.pcb.fabrication.layers[0].primitives.map(
            GerberCircuitJsonCopperImageProjector.flashImage
        )
    )
    assert.equal(first.length, 1)
    assert.equal(first, second)
})

test('Pads of one macro share its parts and keep their own places', () => {
    const document = readCopper([
        '%AMPART*21,1,$1,0.4,0,0,0*%',
        '%ADD10PART,2*%',
        '%ADD11PART,3*%',
        'D10*',
        'X10000Y0D03*',
        '%LR90*%',
        'X50000Y0D03*',
        'D11*',
        'X90000Y0D03*'
    ])
    const { primitives } = document.pcb.fabrication.layers[0]
    const [first, turned, other] = primitives

    assert.equal(first.primitives, turned.primitives)
    assert.notEqual(first.primitives, other.primitives)
    assert.deepEqual(
        primitives.map(({ x, transform }) => [x, transform.rotation]),
        [
            [1, 0],
            [5, 90],
            [9, 90]
        ]
    )
})

test('The frame of a flash fits its shape', () => {
    const frames = {
        'line up to its ends': [['20,1,1.4,-1,0,1,0,0'], [2, 1.4]],
        'turned square': [
            ['21,1,2,2,0,0,45'],
            [2 * Math.SQRT2, 2 * Math.SQRT2]
        ],
        'flat rectangle': [['21,1,3,0.4,0,0,0'], [3, 0.4]],
        'cross of a target mark': [['6,0,0,2,0.25,0.25,1,0.2,4,0'], [4, 4]],
        'cleared part beyond the edge': [
            ['1,1,2,0,0', '21,0,5,0.4,0,0,0'],
            [2, 2]
        ]
    }

    for (const [name, [macro, size]] of Object.entries(frames)) {
        const [{ bounds }] = PcbInteractionIndex.build(layerWith({ macro }))
        const { minX, minY, maxX, maxY } = bounds
        const found = [maxX - minX, maxY - minY]
        found.forEach((value, axis) =>
            assert.equal(
                Math.abs(value - size[axis]) < 0.03,
                true,
                `${name}: ${found} instead of ${size}`
            )
        )
    }
})

test('The drawing leaves room for all flashes', () => {
    const room = (flash) => {
        const [, box] = /viewBox="([^"]+)"/u.exec(
            GerberPcbSvgRenderer.render(layerWith(flash))
        )
        return box.split(' ').map(Number).slice(2)
    }

    const [thermalWidth, thermalHeight] = room({ macro: ['7,0,0,30,20,2,0'] })
    assert.equal(thermalWidth > 29.9 && thermalHeight > 29.9, true)
    const [width, height] = room({
        macro: ['21,1,30,2,0,0,0'],
        transform: ['%LR90*%']
    })
    assert.equal(height > 30 && width < 12, true, `${width} x ${height}`)
})

/** Shapes of a flashed block: two dark ones, a clear one, and a dark one. */
const BLOCK = [
    '%ADD20R,4X4*%',
    '%ADD21C,1*%',
    '%ADD22R,3X1*%',
    '%ABD10*%',
    'D22*',
    'X0Y0D03*',
    'D21*',
    'X0Y15000D03*',
    '%LPC*%',
    'X15000Y0D03*',
    '%LPD*%',
    'X-10000Y-15000D03*',
    '%AB*%'
]

/**
 * Reads which points of a layer are dark in its drawing and in its exports.
 * @param {string[]} rows Commands of the layer.
 * @param {number[][]} points Points.
 * @returns {{ drawing: string, export: string }} One letter for each point.
 */
function darkPoints(rows, points) {
    const document = readCopper(rows)
    const { primitives } = document.pcb.fabrication.layers[0]
    const drawing = new SvgAreas(GerberPcbSvgRenderer.render(document))
    const image = GerberCircuitJsonCopperImageProjector.compose(primitives, {
        area: (compute) => compute()
    })
    const read = (isDark) =>
        points.map((point) => (isDark(point) ? 'D' : '-')).join('')
    return {
        drawing: read((point) => drawing.isDark(point)),
        export: read((point) => imageCovers(image, point))
    }
}

test('A block turns, mirrors, and scales all of its shapes', () => {
    const points = [
        [10, 10],
        [10, 7],
        [7, 10],
        [13, 12],
        [13, 10],
        [7, 12]
    ]
    assert.deepEqual(
        darkPoints(
            [
                ...BLOCK.filter((row) => !row.startsWith('%LP')),
                '%LMX*%',
                '%LR90*%',
                '%LS2*%',
                'D10*',
                'X100000Y100000D03*'
            ],
            points
        ),
        { drawing: 'DDDD--', export: 'DDDD--' }
    )
})

test('The clear shapes of a block also clear what lies below the block', () => {
    const rows = [...BLOCK, 'D20*', 'X100000Y100000D03*']
    const points = [
        [10, 10],
        [11.4, 10],
        [11.8, 10],
        [11.5, 11.5],
        [9, 8.5]
    ]

    assert.deepEqual(darkPoints(rows, points), {
        drawing: 'DDDDD',
        export: 'DDDDD'
    })
    // The bar has a bite now, and so has the square below it.
    assert.deepEqual(
        darkPoints([...rows, 'D10*', 'X100000Y100000D03*'], points),
        { drawing: 'D--DD', export: 'D--DD' }
    )
    // With clear polarity, the shapes that clear are dark.
    assert.deepEqual(
        darkPoints([...rows, '%LPC*%', 'D10*', 'X100000Y100000D03*'], points),
        { drawing: '-DDD-', export: '-DDD-' }
    )
})

test('A block is no pad, but its shapes are pads and tracks', () => {
    const document = readCopper([
        '%ADD20C,0.5*%',
        '%ABD10*%',
        'D20*',
        'X0Y0D03*',
        'X50000Y0D01*',
        '%AB*%',
        'D10*',
        'X100000Y100000D03*'
    ])
    const drawing = new SvgAreas(GerberPcbSvgRenderer.render(document))

    assert.deepEqual(
        ['.pcb-pad', '.pcb-track'].map((kind) =>
            drawing.find(kind).map(({ tag }) => tag)
        ),
        [['circle'], ['line']]
    )
})

test('A mask holds only the shapes that clear something in it', () => {
    const boards = Array.from({ length: 12 }, (_, index) => index * 10)
    const document = readCopper([
        ...BLOCK,
        'D10*',
        ...boards.map((x) => `X${x * 10000}Y0D03*`)
    ])
    const markup = GerberPcbSvgRenderer.render(document)
    const masks = markup.match(/<mask[\s\S]*?<\/mask>/gu)

    assert.equal(masks.length, boards.length)
    for (const mask of masks) {
        const [, width] = /<mask[^>]* width="([\d.]+)"/u.exec(mask)
        assert.equal(mask.match(/<circle/gu).length, 1)
        assert.equal(Number(width) < 20, true, width)
    }
})
