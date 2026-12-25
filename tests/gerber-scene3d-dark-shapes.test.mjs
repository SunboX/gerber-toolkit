import assert from 'node:assert/strict'
import test from 'node:test'

import { GerberCircuitJsonCopperImageProjector } from '../src/convergence/GerberCircuitJsonCopperImageProjector.mjs'
import { GerberAreaOperation } from '../src/core/area/GerberAreaOperation.mjs'
import { GerberBlockShapes } from '../src/core/gerber/GerberBlockShapes.mjs'
import { GerberScene3dDarkShapes } from '../src/scene3d/GerberScene3dDarkShapes.mjs'
import { AreaSamples } from './helpers/AreaSamples.mjs'
import { GerberFiles } from './helpers/GerberFiles.mjs'

const { at, gerber } = GerberFiles

/** Every kind of aperture, also a block that clears a part of itself. */
const APERTURES = [
    '%AMRING*1,1,1.6,0,0*1,0,0.8,0,0*21,1,0.3,2,0,0,30*%',
    '%ADD10C,0.5*%',
    '%ADD11R,1.4X0.6*%',
    '%ADD12O,1.5X0.5*%',
    '%ADD13P,1.2X5*%',
    '%ADD14C,1.2X0.5*%',
    '%ADD15RING*%',
    '%ABD16*%',
    'D11*',
    `${at(0, 0)}D03*`,
    '%LPC*%',
    'D10*',
    `${at(0.4, 0)}D03*`,
    '%LPD*%',
    `${at(-0.6, 0.5)}D03*`,
    '%AB*%'
]

/**
 * Reads the shapes of a layer.
 * @param {string[]} commands Drawing commands.
 * @returns {object[]} Shapes.
 */
const shapesOf = (commands) =>
    GerberFiles.layer(
        'sample-F_Cu.gbr',
        gerber('Copper,L1,Top', [...APERTURES, ...commands])
    ).primitives

/**
 * Lists the shapes of a layer one by one, also those of blocks.
 * @param {object[]} primitives Shapes of the layer.
 * @returns {object[]} Shapes as the layer shows them.
 */
const singleShapes = (primitives) =>
    primitives.flatMap((primitive) =>
        primitive.shape === 'block'
            ? GerberBlockShapes.of(primitive).map(({ placed }) => placed)
            : [primitive]
    )

/**
 * Returns the image of a shape.
 * @param {object} shape Shape.
 * @returns {number[][][][]} Polygons in millimeters.
 */
const imageOf = (shape) =>
    GerberCircuitJsonCopperImageProjector.primitiveGeometry(shape)

/**
 * Returns the area that only one of two images covers.
 * @param {number[][][][]} image Image.
 * @param {number[][][][]} other Other image.
 * @returns {number} Area in square millimeters.
 */
const differenceOf = (image, other) =>
    AreaSamples.area(GerberAreaOperation.difference(image, other)) +
    AreaSamples.area(GerberAreaOperation.difference(other, image))

/**
 * Draws random shapes in both polarities.
 * @param {number} seed Any whole number.
 * @param {number} count Number of shapes.
 * @param {number} corners Number of corners of every area.
 * @returns {string[]} Drawing commands.
 */
const randomLayer = (seed, count, corners) => {
    const random = AreaSamples.random(seed)
    const place = () => at(random(0, 9000) / 1000, random(0, 9000) / 1000)
    const pick = (values) => values[random(0, values.length - 1)]
    const area = () => {
        const x = random(1000, 8000) / 1000
        const y = random(1000, 8000) / 1000
        // The outline runs smoothly from one distance to the next.
        const distances = Array.from({ length: 12 }, () => random(600, 1500))
        const points = Array.from({ length: corners }, (_, index) => {
            const share = (index / corners) * distances.length
            const from = distances[Math.floor(share)]
            const to = distances[Math.ceil(share) % distances.length]
            const radius = (from + (to - from) * (share % 1)) / 1000
            const angle = (index / corners) * Math.PI * 2
            return at(
                x + radius * Math.cos(angle),
                y + radius * Math.sin(angle)
            )
        })
        const [first, ...others] = [...points, points[0]]
        return [
            'G36*',
            `${first}D02*`,
            ...others.map((point) => `${point}D01*`),
            'G37*'
        ]
    }
    return Array.from({ length: count }, () => [
        pick(['%LPD*%', '%LPC*%']),
        pick(['%LMN*%', '%LMX*%', '%LMXY*%']),
        `%LR${random(0, 359)}*%`,
        pick(['%LS1*%', '%LS1.4*%']),
        ...pick([
            () => [`D${random(10, 16)}*`, `${place()}D03*`],
            () => ['D10*', `${place()}D02*`, `${place()}D01*`],
            () => [
                'D10*',
                `${place()}D02*`,
                pick(['G02*', 'G03*']),
                `${place()}I${random(-900, 900)}J${random(-900, 900)}D01*`,
                'G01*'
            ],
            area
        ])()
    ]).flat()
}

test('Every place shows what the last shape over it does', () => {
    // Small areas are cut one by one. Many large ones are joined before.
    for (const [seed, count, corners] of [
        [1, 40, 5],
        [2, 40, 7],
        [3, 60, 12],
        [4, 120, 600]
    ]) {
        const primitives = shapesOf(randomLayer(seed, count, corners))
        const shapes = singleShapes(primitives).map((shape) => ({
            shape,
            image: imageOf(shape)
        }))
        const dark = GerberScene3dDarkShapes.of(primitives).map(
            ({ placed, rest }) => rest || imageOf(placed)
        )
        const places = AreaSamples.places(
            shapes.map(({ image }) => image),
            corners > 100 ? 15 : 45
        )
        for (const [x, y] of places) {
            const last = shapes.findLast(({ image }) =>
                AreaSamples.covers(image, x, y)
            )
            assert.equal(
                dark.some((image) => AreaSamples.covers(image, x, y)),
                Boolean(last) && last.shape.polarity !== 'clear',
                `layer ${seed} at ${x} ${y}`
            )
        }
    }
})

test('Clear shapes cut every dark shape before them and none after them', () => {
    for (const [seed, count, corners] of [
        [11, 50, 6],
        [12, 50, 9],
        [13, 100, 600]
    ]) {
        const primitives = shapesOf(randomLayer(seed, count, corners))
        const shapes = singleShapes(primitives)
        const found = GerberScene3dDarkShapes.of(primitives)
        let index = 0
        shapes.forEach((shape, order) => {
            if (shape.polarity === 'clear') return
            const image = imageOf(shape)
            const left = GerberAreaOperation.difference(
                image,
                shapes
                    .slice(order + 1)
                    .filter(({ polarity }) => polarity === 'clear')
                    .flatMap(imageOf)
            )
            const name = `layer ${seed}, shape ${order}`
            const { type, x, y, x1, y1, points } = shape
            const { placed, rest } = found[index] || {}
            if (
                JSON.stringify([type, x, y, x1, y1, points]) !==
                JSON.stringify(
                    placed && [
                        placed.type,
                        placed.x,
                        placed.y,
                        placed.x1,
                        placed.y1,
                        placed.points
                    ]
                )
            ) {
                // Only shapes without a rest are missing.
                assert.ok(AreaSamples.area(left) < 1e-3, name)
                return
            }
            index += 1
            assert.ok(differenceOf(rest || image, left) < 1e-3, name)
        })
        assert.equal(index, found.length)
    }
})
