import assert from 'node:assert/strict'
import test from 'node:test'

import { GerberCircuitJsonCopperImageProjector } from '../src/convergence/GerberCircuitJsonCopperImageProjector.mjs'
import { GerberCircuitJsonProjector } from '../src/convergence/GerberCircuitJsonProjector.mjs'
import { ProjectLoader } from '../src/project.mjs'
import { AreaSamples } from './helpers/AreaSamples.mjs'

const HEADER = ['%FSLAX46Y46*%', '%MOMM*%']

/**
 * Draws one path with a round aperture. A clear exposure before it makes the
 * layer an ordered image.
 * @param {number} width Aperture diameter.
 * @param {number[][]} points Corners in millionths of a millimeter.
 * @returns {string} Gerber text.
 */
function strokes(width, points) {
    return [
        ...HEADER,
        `%ADD10C,${width}*%`,
        'D10*',
        '%LPC*%',
        'X0Y0D03*',
        '%LPD*%',
        ...points.map(([x, y], index) => `X${x}Y${y}D0${index ? 1 : 2}*`),
        'M02*'
    ].join('\n')
}

/**
 * Loads some layers with their native primitives.
 * @param {Record<string, string>} files Gerber texts by file name.
 * @returns {Record<string, any>} Canonical project.
 */
function load(files) {
    return ProjectLoader.load(
        Object.entries(files).map(([name, data]) => ({ name, data })),
        { extensions: ['gerber.native-model'] }
    )
}

/**
 * Returns the image of all copper areas of a document.
 * @param {Record<string, any>} document Canonical document.
 * @returns {number[][][][]} Image with closed rings.
 */
function copper(document) {
    const ring = ({ vertices }) =>
        [...vertices, vertices[0]].map(({ x, y }) => [x, y])
    return document.model
        .filter((row) => row.type === 'pcb_copper_pour')
        .map(({ brep_shape: shape }) => [
            ring(shape.outer_ring),
            ...shape.inner_rings.map(ring)
        ])
}

/**
 * Returns the shapes a layer was drawn with, one image for every exposure.
 * @param {Record<string, any>} document Canonical document.
 * @returns {number[][][][][]} Dark images.
 */
function exposures(document) {
    const [layer] = document.extensions.gerber.native.pcb.fabrication.layers
    return layer.primitives
        .filter((primitive) => primitive.polarity !== 'clear')
        .map((primitive) =>
            GerberCircuitJsonCopperImageProjector.primitiveGeometry(primitive)
        )
}

// Every sample made the area computation of version 0.4.5 fail.
const SAMPLES = {
    'output ring of strokes': strokes(0.554, [
        [0, 0],
        [48260, -152400],
        [-20320, -35560],
        [-157480, -106680]
    ]),
    'output ring of an arc of short strokes': strokes(0.3, [
        [-204259, 343916],
        [-246042, 315378],
        [-283888, 281793],
        [-317192, 243699],
        [-345420, 201706],
        [-368120, 156485],
        [-384930, 108760],
        [-395581, 59295],
        [-399901, 8880],
        [-397823, -41676],
        [-389379, -91565],
        [-374704, -139989],
        [-354033, -186174]
    ]),
    'output ring of a macro with nearly equal edges': [
        ...HEADER,
        '%AMROUNDED*',
        '21,1,0.94,0.13,0,0,0*',
        '21,1,0.4,0.67,0,0,0*',
        '1,1,0.54,0.2,0.065*',
        '1,1,0.54,-0.2,0.065*',
        '1,1,0.54,-0.2,-0.065*',
        '1,1,0.54,0.2,-0.065*%',
        '%ADD10ROUNDED*%',
        'D10*',
        'X190000Y290000D03*',
        'M02*'
    ].join('\n'),
    'segment in the sweep line of strokes': strokes(0.854, [
        [300000, 300000],
        [343180, 414300],
        [467640, 376200],
        [498120, 259360],
        [383820, 292380],
        [233960, 185700]
    ]),
    'segment in the sweep line of an arc': strokes(0.7, [
        [-386880, 49236],
        [-388692, 31910],
        [-389730, 14521],
        [-389989, -2897],
        [-389471, -20310],
        [-388175, -37682],
        [-386105, -54978],
        [-383265, -72165],
        [-379660, -89208],
        [-375298, -106073],
        [-370187, -122727],
        [-364337, -139135],
        [-357760, -155266]
    ]),
    'endless recursion between rings': strokes(0.4572, [
        [0, 0],
        [-25400, 0],
        [-203200, -177800],
        [-228600, 127000],
        [-355600, -152400],
        [-330200, 127000],
        [-254000, -25400],
        [-533400, 177800],
        [-431800, 355600],
        [-482600, 508000],
        [-660400, 609600],
        [-355600, 381000],
        [-330200, 304800],
        [-177800, 381000],
        [-482600, 685800],
        [-584200, 787400],
        [-660400, 533400],
        [-762000, 431800]
    ]),
    'endless loop at the ends of edges': strokes(0.954, [
        [100000, -200000],
        [196520, -210160],
        [181280, -146660],
        [166040, -278740],
        [183820, -156820],
        [280340, -32360],
        [171120, -52680],
        [130480, 28600],
        [196520, 125120],
        [348920, 150520],
        [234620, 20980],
        [371780, -123800],
        [298120, 23520],
        [341300, -62840],
        [417500, -113640]
    ])
}

for (const [name, text] of Object.entries(SAMPLES)) {
    test(`a layer that used to fail opens with its whole area: ${name}`, () => {
        const project = load({ 'invented.gtl': text })
        const [document] = project.documents
        const image = copper(document)
        const drawn = exposures(document)

        assert.deepEqual(project.diagnostics, [])
        assert.ok(image.length > 0)
        for (const [x, y] of AreaSamples.places(drawn, 40)) {
            assert.equal(
                AreaSamples.covers(image, x, y),
                drawn.some((shape) => AreaSamples.covers(shape, x, y))
            )
        }
    })
}

test('a package opens all layers although every one of them used to fail', () => {
    const suffixes = ['gtl', 'gbl', 'gts', 'gto', 'gbo', 'gtp', 'g1']
    const files = Object.fromEntries(
        Object.values(SAMPLES).map((text, index) => [
            `invented.${suffixes[index]}`,
            text
        ])
    )
    const project = load(files)
    // Every row is named after the layer it belongs to.
    const drawn = new Set(
        project.documents[0].model.flatMap((row) =>
            Object.entries(row)
                .filter(([key]) => key === `${row.type}_id`)
                .map(([, id]) => /_(\d+)_/u.exec(id)?.[1])
        )
    )

    assert.deepEqual(project.diagnostics, [])
    assert.equal(project.statistics.loadedLayerCount, suffixes.length)
    suffixes.forEach((suffix, index) => {
        assert.ok(drawn.has(String(index)), suffix)
    })
})

test('copper keeps its area under a mask with nearly the same edges', () => {
    const count = 12
    const pads = (grow) => {
        const [a, b, c, d] = [0.94, 0.13, 0.4, 0.67].map((size) =>
            (size + grow).toFixed(6)
        )
        return [
            ...HEADER,
            '%AMROUNDED*',
            `21,1,${a},${b},0,0,0*`,
            `21,1,${c},${d},0,0,0*`,
            '1,1,0.54,0.2,0.065*',
            '1,1,0.54,-0.2,0.065*',
            '1,1,0.54,-0.2,-0.065*',
            '1,1,0.54,0.2,-0.065*%',
            '%ADD10ROUNDED*%',
            'D10*',
            ...Array.from(
                { length: count },
                (_, index) => `X${index * 1190000}Y${index * 29}D03*`
            ),
            'M02*'
        ].join('\n')
    }
    const project = load({
        'invented.gtl': pads(0),
        'invented.gts': pads(0.000002)
    })
    const [document] = project.documents
    const covered = document.model.filter(
        (row) => row.covered_with_solder_mask === true
    )
    const shapes = exposures(document)

    assert.deepEqual(project.diagnostics, [])
    assert.equal(shapes.length, count)
    assert.ok(AreaSamples.area(copper({ model: covered })) < 1e-4)
    assert.ok(
        Math.abs(
            AreaSamples.area(copper(document)) - AreaSamples.area(shapes.flat())
        ) < 1e-4
    )
})

test('a layer may have more rows than one call takes arguments', () => {
    const count = 140_000
    const primitives = Array.from({ length: count }, (_, index) => ({
        type: 'line',
        x1: index % 400,
        y1: Math.floor(index / 400),
        x2: (index % 400) + 0.5,
        y2: Math.floor(index / 400),
        width: 0.1
    }))
    const model = GerberCircuitJsonProjector.project({
        pcb: {
            fabrication: {
                layers: [
                    {
                        fileName: 'invented.gto',
                        role: 'silkscreen',
                        side: 'top',
                        primitives
                    }
                ]
            }
        }
    })

    assert.equal(
        model.filter((row) => row.type === 'pcb_silkscreen_line').length,
        count
    )
})
