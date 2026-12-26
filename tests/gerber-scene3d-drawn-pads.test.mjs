import assert from 'node:assert/strict'
import test from 'node:test'

import { PcbScene3dBuilder } from '../src/legacy-scene3d.mjs'
import { AreaSamples } from './helpers/AreaSamples.mjs'
import { CopperShapes } from './helpers/CopperShapes.mjs'
import { GerberFiles } from './helpers/GerberFiles.mjs'
import { SceneCopper } from './helpers/SceneCopper.mjs'

const { arc, flash, hole, line, slot, turned } = CopperShapes
const { at, gerber } = GerberFiles

/** Places closer to an edge tell nothing, because round shapes have straight sides. */
const MARGIN = 0.03

/** @typedef {import('./helpers/CopperShapes.mjs').CopperShape} CopperShape */
/** @typedef {import('./helpers/CopperShapes.mjs').DrilledShape} DrilledShape */

/**
 * Builds the scene of a board of 20 by 10 millimeters with the same copper on
 * both sides.
 * @param {string[]} commands Copper commands.
 * @param {DrilledShape[]} holes Holes.
 * @param {Record<string, string>} [files] Other files.
 * @returns {object} Scene.
 */
const sceneOf = (commands, holes, files = {}) =>
    PcbScene3dBuilder.build(
        GerberFiles.board({
            'sample-Edge_Cuts.gbr': gerber('Profile,NP', [
                '%ADD10C,0.100*%',
                'D10*',
                `${at(0, 0)}D02*`,
                `${at(20, 0)}D01*`,
                `${at(20, 10)}D01*`,
                `${at(0, 10)}D01*`,
                `${at(0, 0)}D01*`
            ]),
            'sample-F_Cu.gbr': gerber('Copper,L1,Top', commands),
            'sample-B_Cu.gbr': gerber('Copper,L2,Bot', commands),
            'sample-PTH.drl': CopperShapes.drillFile(holes),
            ...files
        })
    )

/**
 * Checks that both sides of a scene show the copper of the files and nothing
 * else, and that no stroke lies over a hole.
 * @param {string} name Name of the sample.
 * @param {CopperShape[]} shapes Copper of the files.
 * @param {DrilledShape[]} holes Holes of the files.
 * @param {{ scene?: object, step?: number, isCopper?: (x: number, y: number) => boolean }} [options] A scene, the distance between two places, and what else decides about copper.
 * @returns {object} Scene.
 */
const assertCopper = (name, shapes, holes, options = {}) => {
    const {
        scene = sceneOf(CopperShapes.commands(shapes), holes),
        step = 0.11,
        isCopper = () => true
    } = options
    const layers = ['top', 'bottom'].map((side) => new SceneCopper(scene, side))
    const seen = { copper: 0, hole: 0, bare: 0 }
    for (const [x, y] of CopperShapes.places(shapes, step)) {
        const distances = [...shapes, ...holes].map(({ distance }) =>
            distance(x, y)
        )
        if (distances.some((distance) => Math.abs(distance) < MARGIN)) continue

        const isInHole = distances
            .slice(shapes.length)
            .some((distance) => distance < 0)
        const isInCopper =
            distances
                .slice(0, shapes.length)
                .some((distance) => distance < 0) && isCopper(x, y)
        const place = isInHole ? 'hole' : isInCopper ? 'copper' : 'bare'
        seen[place] += 1
        for (const layer of layers) {
            const { isPad, isStroke } = layer.at(x, y)
            const text = `${name}: ${place} at ${x} ${y}`
            if (place === 'hole') assert.equal(isStroke, false, text)
            else assert.equal(isPad || isStroke, place === 'copper', text)
        }
    }
    assert.ok(seen.copper > 20 && seen.bare > 20, name)
    assert.ok(!holes.length || seen.hole > 3, name)
    return scene
}

test('Pads drawn with a round pen lose nothing but their hole', () => {
    for (const angle of [0, 30, -70, 90]) {
        for (const [name, holes] of [
            ['round hole', [hole(10, 5, 1)]],
            ['slot', [slot(10, 5, 3, angle, 1)]],
            ['slot across', [slot(10, 5, 0.6, angle + 90, 0.8)]]
        ]) {
            const text = `${name} at ${angle} degrees`
            const pad = [turned(10, 5, 3, angle, 2)]
            const { detail } = assertCopper(text, pad, holes)

            // On each side, it stays one track that names its hole.
            assert.deepEqual([detail.polygons, detail.arcs], [[], []], text)
            assert.deepEqual(
                detail.tracks.map((track) => [
                    track.layerId,
                    track.holes.length
                ]),
                [
                    [1, 1],
                    [32, 1]
                ],
                text
            )
        }
    }
})

test('Drawn and flashed pads show the same copper', () => {
    for (const angle of [0, 30, -70]) {
        const run = [
            1.5 * Math.cos((angle * Math.PI) / 180),
            1.5 * Math.sin((angle * Math.PI) / 180)
        ]
        for (const [name, holes] of [
            ['round hole', [hole(10, 5, 1)]],
            ['slot', [slot(10, 5, 3, angle, 1)]],
            ['hole at one end', [hole(10 - run[0], 5 - run[1], 1)]]
        ]) {
            const drawn = turned(10, 5, 3, angle, 2)
            const layers = [drawn, flash(10, 5, 3, angle, 2)].map(
                (shape) =>
                    new SceneCopper(
                        sceneOf(CopperShapes.commands([shape]), holes),
                        'top'
                    )
            )
            let copper = 0
            for (const [x, y] of CopperShapes.places([drawn], 0.13)) {
                const isNearEdge = [drawn, ...holes].some(
                    ({ distance }) => Math.abs(distance(x, y)) < MARGIN
                )
                if (isNearEdge || holes[0].distance(x, y) < 0) continue
                const [isDrawn, isFlashed] = layers.map((layer) =>
                    Object.values(layer.at(x, y)).includes(true)
                )
                assert.equal(isDrawn, isFlashed, `${name} ${angle} ${x} ${y}`)
                if (isDrawn) copper += 1
            }
            assert.ok(copper > 200, `${name}: ${copper} places`)
        }
    }
})

test('Arcs, dots, and strokes with several holes lose nothing but the holes', () => {
    const [left, right] = [150, 30].map((angle) => [
        10 + 2.5 * Math.cos((angle * Math.PI) / 180),
        3 + 2.5 * Math.sin((angle * Math.PI) / 180)
    ])
    for (const [name, shapes, holes] of [
        ['arc', [arc(10, 3, 2.5, 30, 120, 1.6)], [hole(10, 5.5, 0.8)]],
        [
            'arc with a hole at both ends',
            [arc(10, 3, 2.5, 150, -120, 1.6)],
            [hole(...left, 0.8), hole(...right, 0.8)]
        ],
        [
            'arc that ends in a flashed pad',
            [flash(10, 5, 0, 0, 2), arc(10, 8, 3, -90, 80, 0.3)],
            [hole(10, 5, 1)]
        ],
        ['dot', [line(10, 5, 10, 5, 2)], [hole(10, 5, 1)]],
        [
            'three holes',
            [line(7, 5, 13, 5, 2)],
            [hole(7.4, 5, 1), hole(10, 5, 1), hole(12.6, 5, 1)]
        ],
        [
            'holes that touch each other',
            [line(7, 5, 13, 5, 2)],
            [hole(9.5, 5, 1), hole(10.2, 5, 1), slot(10, 5, 1, 90, 0.5)]
        ],
        [
            'cross',
            [line(8, 5, 12, 5, 1.4), line(10, 3, 10, 7, 1.4)],
            [hole(10, 5, 1)]
        ]
    ]) {
        assertCopper(name, shapes, holes)
    }
})

test('Holes at the edge of a stroke notch it', () => {
    for (const [name, shape, drilled] of [
        ['beside it', line(8, 5, 12, 5, 2), hole(10, 6, 1)],
        ['beyond its end', line(8.5, 5, 11.5, 5, 2), hole(7.5, 5, 1)],
        ['as wide as it', line(8, 5, 12, 5, 1), hole(10, 5, 1)],
        ['along its edge', line(8, 5, 12, 5, 2), slot(10, 6, 1.5, 0, 0.6)]
    ]) {
        assertCopper(name, [shape], [drilled])
    }
})

test('Pads painted with many narrow strokes keep the copper around their hole', () => {
    const strokes = Array.from({ length: 7 }, (_, index) =>
        line(8, 4.1 + index * 0.3, 12, 4.1 + index * 0.3, 0.4)
    )
    for (const [name, drilled] of [
        ['round hole', hole(10, 5, 1)],
        ['slot', slot(10, 5, 2, 0, 0.8)]
    ]) {
        assertCopper(name, strokes, [drilled])
    }
})

test('Tracks that end in a drawn pad leave no gap and cover no hole', () => {
    const pad = line(9.5, 5, 10.5, 5, 2)
    for (const angle of [0, 14, 90, 200, 315]) {
        const radians = (angle * Math.PI) / 180
        const track = line(
            10,
            5,
            10 + 4 * Math.cos(radians),
            5 + 4 * Math.sin(radians),
            0.3
        )
        for (const shapes of [
            [pad, track],
            [track, pad]
        ]) {
            const { detail } = assertCopper(
                `track at ${angle} degrees`,
                shapes,
                [hole(10, 5, 1)]
            )
            // Nothing is split, and all of them name the hole.
            assert.deepEqual(
                detail.tracks.map((track) => track.holes?.length),
                [1, 1, 1, 1],
                `${angle}`
            )
        }
    }
})

test('Wide tracks keep their copper beside the hole of a via', () => {
    const via = flash(10, 5, 0, 0, 0.6)
    for (const track of [
        line(6, 5, 14, 5, 2),
        line(6, 5, 14, 5, 0.5),
        line(6, 5.2, 14, 5.2, 1.2)
    ]) {
        assertCopper('via', [via, track], [hole(10, 5, 0.3)], { step: 0.05 })
    }
})

test('Tracks that end in pads or pass bare holes stay as they were', () => {
    const angles = [0, 45, 90, 135, 180, 225, 270, 315]
    const pad = flash(10, 5, 1, 0, 2)
    // They end beside the middle, as many programs draw them.
    const tracks = angles.map((angle) => {
        const radians = (angle * Math.PI) / 180
        return line(
            10.1,
            4.9,
            10 + 4 * Math.cos(radians),
            5 + 4 * Math.sin(radians),
            0.4
        )
    })
    const { detail } = sceneOf(
        CopperShapes.commands([pad, ...tracks, line(2, 1, 2, 9, 0.4)]),
        [hole(10, 5, 1), hole(2, 5, 1)]
    )
    assert.deepEqual([detail.polygons, detail.arcs], [[], []])
    // On each side one per direction, and two around the bare hole.
    assert.equal(detail.tracks.length, 2 * (angles.length + 2))
    assert.ok(detail.tracks.every((track) => !('holes' in track)))

    const MILS_PER_MM = 1000 / 25.4
    const ends = detail.tracks
        .filter(({ x1 }) => Math.abs(x1 - 2 * MILS_PER_MM) < 0.01)
        .flatMap(({ y1, y2 }) => [y1, y2])
        .map((y) => Math.abs(y / MILS_PER_MM - 5).toFixed(3))
    // The bare hole keeps half a track width free around itself.
    assert.deepEqual([...new Set(ends)].sort(), ['0.700', '4.000'])
})

test('Tracks at a slot lose nothing but the slot', () => {
    const milled = slot(10, 5, 9, 20, 1)
    const pad = flash(10, 5, 4, 0, 1.6)
    for (const [name, shapes, drilled, expected] of [
        // It runs along the slot at a distance of 1.35 mm.
        ['beside a bare slot', [turned(9.3, 6.9, 12, 20, 0.3)], milled],
        ['across a bare slot', [line(9, 1, 9, 9, 0.3)], milled, 1],
        [
            'beside the pad of a slot',
            [pad, line(4, 6.5, 16, 6.5, 0.3)],
            slot(10, 5, 4, 0, 0.8)
        ],
        [
            'from the pad of a slot sideways',
            [pad, line(10, 5, 10, 9, 0.3)],
            slot(10, 5, 4, 0, 0.8),
            1
        ]
    ]) {
        const { detail } = assertCopper(name, shapes, [drilled])
        assert.deepEqual(
            detail.tracks.map((track) => track.holes?.length),
            [expected, expected],
            name
        )
        assert.equal('holes' in detail.tracks[0], Boolean(expected), name)
    }
})

test('A drawn pad that clear shapes have cut shows its hole too', () => {
    const pad = line(8.5, 5, 11.5, 5, 2)
    const drilled = hole(9.2, 5, 1)
    const commands = [
        ...CopperShapes.commands([pad]),
        '%LPC*%',
        '%ADD20R,0.400X3.000*%',
        'D20*',
        `${at(11.5, 5)}D03*`
    ]
    assertCopper('cut pad', [pad], [drilled], {
        scene: sceneOf(commands, [drilled]),
        isCopper: (x) => Math.abs(x - 11.5) > 0.2
    })
})

test('Plated slots in drawn copper state that their wall is copper', () => {
    const drawn = [line(8.5, 5, 11.5, 5, 2)]
    const area = [
        'G36*',
        `${at(6, 2)}D02*`,
        `${at(14, 2)}D01*`,
        `${at(14, 8)}D01*`,
        `${at(6, 8)}D01*`,
        `${at(6, 2)}D01*`,
        'G37*'
    ]
    const slots = [slot(10, 5, 2, 0, 1)]
    for (const [name, commands, files, expected] of [
        ['drawn pad', CopperShapes.commands(drawn), {}, [true]],
        ['area', area, {}, [true]],
        [
            'slot that is not plated',
            CopperShapes.commands(drawn),
            { 'sample-PTH.drl': CopperShapes.drillFile(slots, false) },
            [undefined]
        ],
        [
            'copper beside the slot',
            CopperShapes.commands([line(8.5, 7, 11.5, 7, 2)]),
            {},
            [undefined]
        ],
        // These pads tell it by their sizes, the one of the bottom has no hole.
        [
            'flashed pad',
            CopperShapes.commands([flash(10, 5, 3, 0, 2)]),
            {},
            [undefined, undefined]
        ],
        [
            'round hole',
            CopperShapes.commands(drawn),
            { 'sample-PTH.drl': CopperShapes.drillFile([hole(10, 5, 1)]) },
            [undefined]
        ]
    ]) {
        const { detail } = sceneOf(commands, slots, files)
        const pads = detail.pads.map((pad) => pad.barrelOnly)
        assert.deepEqual(pads, expected, name)
        const barrels = detail.vias.filter((via) => via.barrelOnly)
        assert.equal(barrels.length, name === 'round hole' ? 1 : 0, name)
    }
})

test('Outlines of holes keep off their circle', () => {
    // A viewer that takes the same hole out again has nothing left to cut.
    const { detail } = sceneOf(
        CopperShapes.commands([line(8.5, 5, 11.5, 5, 2)]),
        [hole(10, 5, 1)]
    )
    const MILS_PER_MM = 1000 / 25.4
    const [x, y, radius] = [10, 5, 0.5].map((value) => value * MILS_PER_MM)
    const [[loop], [other]] = detail.tracks.map(({ holes }) => holes)
    // Both sides share the outline of a hole.
    assert.equal(loop, other)
    loop.forEach((from, index) => {
        const to = loop[(index + 1) % loop.length]
        const length = Math.hypot(to.x - from.x, to.y - from.y)
        if (length < 0.001) return
        const cross =
            (to.x - from.x) * (y - from.y) - (to.y - from.y) * (x - from.x)
        const distance = Math.abs(cross) / length
        assert.ok(distance > radius && distance < radius + 0.02)
    })
})

test('A hole that two drill files state is cut once', () => {
    const pad = line(8.5, 5, 11.5, 5, 2)
    const holes = [hole(10, 5, 1)]
    const { detail } = assertCopper('two files', [pad], holes, {
        scene: sceneOf(CopperShapes.commands([pad]), holes, {
            'sample-more-PTH.drl': CopperShapes.drillFile(holes)
        })
    })
    assert.deepEqual(
        detail.tracks.map((track) => track.holes.length),
        [1, 1]
    )
})

test('Drawn pads are bare where the solder mask is open over them', () => {
    const pad = line(8.5, 5, 11.5, 5, 2)
    const holes = [hole(10, 5, 1)]
    const { detail } = sceneOf(CopperShapes.commands([pad]), holes, {
        'sample-F_Mask.gbr': gerber(
            'Soldermask,Top',
            CopperShapes.commands([line(8.5, 5, 11.5, 5, 2.2)])
        ),
        'sample-B_Mask.gbr': gerber(
            'Soldermask,Bot',
            CopperShapes.commands([line(1, 1, 2, 1, 1)])
        )
    })
    assert.deepEqual(
        detail.tracks.map(({ layerId, hasSolderMask, solderMaskOpening }) => [
            layerId,
            hasSolderMask,
            Boolean(solderMaskOpening)
        ]),
        [
            [1, true, true],
            [32, true, false]
        ]
    )
})

test('Random boards with drawn pads show the copper of their files', () => {
    for (let seed = 1; seed <= 12; seed += 1) {
        const random = AreaSamples.random(seed)
        const shapes = []
        const holes = []
        const middles = []
        for (const column of [0, 1, 2, 3]) {
            for (const row of [0, 1]) {
                const x = 2.5 + column * 5 + random(-30, 30) / 100
                const y = 2.5 + row * 5 + random(-30, 30) / 100
                const angle = random(0, 179)
                const width = random(10, 20) / 10
                const length = random(0, 20) / 10
                const diameter = width * (random(30, 70) / 100)
                middles.push([x, y])
                shapes.push(
                    random(0, 3)
                        ? turned(x, y, length, angle, width)
                        : flash(x, y, length, angle, width)
                )
                holes.push(
                    random(0, 1)
                        ? hole(x, y, Number(diameter.toFixed(3)))
                        : slot(
                              x,
                              y,
                              length + 0.1,
                              angle,
                              Number(diameter.toFixed(3))
                          )
                )
            }
        }
        // Tracks cross the pads and their holes and end between the pads.
        for (let index = 0; index < 4; index += 1) {
            const [x, y] = middles[random(0, middles.length - 1)]
            shapes.push(
                line(x, y - 2.5, x + random(-10, 10) / 10, y + 2.5, 0.2)
            )
        }
        assertCopper(`board ${seed}`, shapes, holes, { step: 0.17 })
    }
})
