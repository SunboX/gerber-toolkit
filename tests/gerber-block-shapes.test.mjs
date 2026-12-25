import assert from 'node:assert/strict'
import test from 'node:test'
import { GerberCircuitJsonCopperImageProjector } from '../src/convergence/GerberCircuitJsonCopperImageProjector.mjs'
import { GerberBlockShapes } from '../src/core/gerber/GerberBlockShapes.mjs'
import { PcbScene3dBuilder } from '../src/legacy-scene3d.mjs'
import { GerberFiles } from './helpers/GerberFiles.mjs'

const { at, gerber } = GerberFiles

const MILS_PER_MM = 1000 / 25.4

/** Transforms of flashes. */
const TRANSFORMS = [
    [],
    ['%LR30*%'],
    ['%LMX*%'],
    ['%LMY*%', '%LR-70*%'],
    ['%LMXY*%', '%LS0.6*%'],
    ['%LMX*%', '%LR200*%', '%LS1.5*%']
]

/** Every kind of shape, each with a transform of its own. */
const APERTURES = [
    '%AMPART*21,1,1.4,0.5,0.6,0.2,20*7,-1,0,1.2,0.8,0.2,10*%',
    '%ADD20C,0.8*%',
    '%ADD21R,1.6X0.6X0.3*%',
    '%ADD22O,1.5X0.5*%',
    '%ADD23P,1.2X5X12*%',
    '%ADD24PART*%',
    '%ADD25C,0.2*%',
    '%ABD30*%',
    'D20*',
    `${at(-2, -2)}D03*`,
    '%LMY*%',
    '%LR25*%',
    'D21*',
    `${at(0, -2)}D03*`,
    'D22*',
    `${at(2, -2)}D03*`,
    '%LS1.3*%',
    'D23*',
    `${at(-2, 0)}D03*`,
    'D24*',
    `${at(0.5, 0)}D03*`,
    '%LMN*%',
    '%LR0*%',
    '%LS1*%',
    'D25*',
    `${at(2, 0)}D02*`,
    `${at(2.6, 0.7)}D01*`,
    `${at(-2, 2)}D02*`,
    'G02*',
    `${at(-1, 1)}I1000J0D01*`,
    'G01*',
    'G36*',
    `${at(1, 1.4)}D02*`,
    `${at(2.4, 1.6)}D01*`,
    `${at(1.3, 2.4)}D01*`,
    `${at(1, 1.4)}D01*`,
    'G37*',
    '%AB*%'
]

/**
 * Reads the shapes of a copper layer.
 * @param {string[]} commands Commands of the layer.
 * @returns {object[]} Shapes.
 */
const shapesOf = (commands) =>
    GerberFiles.layer('sample-F_Cu.gbr', gerber('Copper,L1,Top', commands))
        .primitives

/**
 * Returns the area of an image.
 * @param {number[][][][]} image Polygons with their holes.
 * @returns {number} Area in square millimeters.
 */
const areaOf = (image) =>
    image.reduce(
        (sum, rings) =>
            sum +
            rings.reduce((area, ring, index) => {
                const doubled = ring
                    .slice(1)
                    .reduce(
                        (total, [x, y], corner) =>
                            total + ring[corner][0] * y - x * ring[corner][1],
                        0
                    )
                return area + ((index ? -1 : 1) * Math.abs(doubled)) / 2
            }, 0),
        0
    )

/**
 * Composes shapes into one image.
 * @param {object[]} shapes Shapes in the order of the file.
 * @returns {number[][][][]} Polygons with their holes.
 */
const imageOf = (shapes) =>
    GerberCircuitJsonCopperImageProjector.compose(shapes, {
        area: (compute) => compute()
    })

/**
 * Builds the 3D scene of a board of 20 by 10 millimeters.
 * @param {Record<string, string>} files Files by name without the outline.
 * @returns {{ detail: object, placeOf: (x: number, y: number) => number[] }} Details, and a function that converts a scene position to the millimeters of the files.
 */
const sceneOf = (files) => {
    const outline = gerber('Profile,NP', [
        '%ADD10C,0.100*%',
        'D10*',
        `${at(0, 0)}D02*`,
        `${at(20, 0)}D01*`,
        `${at(20, 10)}D01*`,
        `${at(0, 10)}D01*`,
        `${at(0, 0)}D01*`
    ])
    const { board, detail } = PcbScene3dBuilder.build(
        GerberFiles.board({ 'sample-Edge_Cuts.gbr': outline, ...files })
    )
    return {
        detail,
        placeOf: (x, y) =>
            [x, 2 * board.centerY - y].map(
                (value) => Number((value / MILS_PER_MM).toFixed(3)) || 0
            )
    }
}

test('The shapes of a block, one by one, make the image of the block', () => {
    for (const outer of TRANSFORMS) {
        for (const inner of TRANSFORMS) {
            const blocks = shapesOf([
                ...APERTURES,
                '%ABD31*%',
                ...inner,
                'D30*',
                `${at(1, 0.5)}D03*`,
                '%LMN*%',
                '%LR0*%',
                '%LS1*%',
                'D20*',
                `${at(-3, 1)}D03*`,
                '%AB*%',
                ...outer,
                'D31*',
                `${at(12, 7)}D03*`
            ])
            const single = blocks.flatMap((block) =>
                GerberBlockShapes.of(block).map(({ placed }) => placed)
            )
            // Both images together are larger when a shape lies elsewhere.
            // Circles have corners, which lie elsewhere after mirroring.
            const areas = [blocks, single, [...blocks, ...single]].map(
                (shapes) => areaOf(imageOf(shapes))
            )
            const name = [...outer, 'around', ...inner].join(' ')

            assert.equal(single.length, 9, name)
            for (const area of areas) {
                assert.equal(Math.abs(area / areas[0] - 1) < 5e-4, true, name)
            }
        }
    }
})

test('A block states its own shapes beside those of the layer', () => {
    const [block] = shapesOf([
        ...APERTURES,
        '%LR90*%',
        'D30*',
        `${at(5, 5)}D03*`
    ])
    const found = GerberBlockShapes.of(block)

    assert.deepEqual(
        found.map(({ shape }) => shape),
        block.primitives
    )
    // The first flash lies left below the middle, and right below it when the
    // block has turned.
    const [{ shape, placed }] = found
    assert.deepEqual([shape.x, shape.y], [3, 3])
    assert.deepEqual(
        [placed.x, placed.y].map((value) => Number(value.toFixed(6))),
        [7, 3]
    )
})

test('Scenes show the shapes of a block where the block puts them', () => {
    const block = [
        '%ADD20R,1.2X0.4*%',
        '%ADD21C,0.2*%',
        '%ABD10*%',
        '%LR10*%',
        'D20*',
        `${at(1, 0.5)}D03*`,
        '%LR0*%',
        'D21*',
        `${at(0, 0)}D02*`,
        `${at(-1, 0)}D01*`,
        '%AB*%',
        '%LMX*%',
        '%LR90*%',
        '%LS2*%',
        'D10*',
        `${at(10, 5)}D03*`
    ]
    const { detail, placeOf } = sceneOf({
        'sample-F_Cu.gbr': gerber('Copper,L1,Top', block),
        'sample-F_SilkS.gbr': gerber('Legend,Top', block)
    })
    const [pad] = detail.pads
    const millimeters = (value) => Number((value / MILS_PER_MM).toFixed(3))
    const ends = (line) => [
        placeOf(line.x1, line.y1),
        placeOf(line.x2, line.y2),
        millimeters(line.width)
    ]

    assert.equal(detail.pads.length, 1)
    assert.deepEqual(placeOf(pad.x, pad.y), [9, 3])
    assert.deepEqual([pad.sizeTopX, pad.sizeTopY].map(millimeters), [2.4, 0.8])
    // Mirroring turns the flash the other way around: 90 degrees minus 10. The
    // scene counts angles the other way around too.
    assert.equal((pad.rotation + 80) % 180, 0)
    assert.deepEqual(detail.tracks.map(ends), [[[10, 5], [10, 7], 0.4]])
    assert.deepEqual(detail.silkscreen.top.tracks.map(ends), [
        [[10, 5], [10, 7], 0.4]
    ])
})

test('What a block clears is no copper in scenes', () => {
    const square = (size) => [
        'G36*',
        `${at(-size, -size)}D02*`,
        `${at(size, -size)}D01*`,
        `${at(size, size)}D01*`,
        `${at(-size, size)}D01*`,
        `${at(-size, -size)}D01*`,
        'G37*'
    ]
    const block = [
        '%ADD20C,0.6*%',
        '%ABD10*%',
        ...square(2),
        '%LPC*%',
        ...square(1),
        'D20*',
        `${at(1.5, 1.5)}D03*`,
        '%LPD*%',
        `${at(0, 0)}D03*`,
        '%AB*%'
    ]
    const read = (polarity) => {
        const { detail, placeOf } = sceneOf({
            'sample-F_Cu.gbr': gerber('Copper,L1,Top', [
                ...block,
                polarity,
                'D10*',
                `${at(10, 5)}D03*`
            ])
        })
        return {
            pads: detail.pads.map(({ x, y }) => placeOf(x, y)),
            areas: detail.polygons.map(({ points, holes = [] }) => [
                Math.max(...points.map(({ x, y }) => placeOf(x, y)[0])),
                holes.length
            ])
        }
    }

    assert.deepEqual(read('%LPD*%'), { pads: [[10, 5]], areas: [[12, 2]] })
    // With clear polarity, only the shapes that clear are dark. The pad that
    // the block draws last cuts them.
    assert.deepEqual(read('%LPC*%'), { pads: [[11.5, 6.5]], areas: [[11, 1]] })
})
