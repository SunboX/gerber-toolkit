import assert from 'node:assert/strict'
import test from 'node:test'

import { PcbScene3dBuilder } from '../src/legacy-scene3d.mjs'
import { AreaSamples } from './helpers/AreaSamples.mjs'
import { GerberFiles } from './helpers/GerberFiles.mjs'

const { at, excellon, gerber, roundRect, roundRectMacro } = GerberFiles

const MILS_PER_MM = 1000 / 25.4
const PLATED = 'Plated,1,2,PTH'
const OUTLINE = gerber('Profile,NP', [
    '%ADD10C,0.100*%',
    'D10*',
    'X0Y0D02*',
    'X20000Y0D01*',
    'X20000Y10000D01*',
    'X0Y10000D01*',
    'X0Y0D01*'
])

/**
 * Builds the scene of a board of 20 by 10 millimeters.
 * @param {Record<string, string>} files Files by name without the outline.
 * @returns {object} Scene.
 */
const sceneOf = (files) =>
    PcbScene3dBuilder.build(
        GerberFiles.board({ 'sample-Edge_Cuts.gbr': OUTLINE, ...files })
    )

/**
 * Builds a scene from the commands of its top copper.
 * @param {string[]} commands Copper commands.
 * @param {Record<string, string>} [files] Other files.
 * @returns {object} Scene.
 */
const sceneOfTop = (commands, files = {}) =>
    sceneOf({
        'sample-F_Cu.gbr': gerber('Copper,L1,Top', commands),
        ...files
    })

/**
 * Converts a scene position to the millimeters of the files.
 * @param {object} scene Scene.
 * @param {number} x Scene X.
 * @param {number} y Scene Y.
 * @returns {number[]} X and Y with three decimals.
 */
const placeOf = (scene, x, y) =>
    [x, 2 * scene.board.centerY - y].map((value) =>
        Number((value / MILS_PER_MM).toFixed(3))
    )

/**
 * Finds the pad of a scene that lies closest to a place.
 * @param {object} scene Scene.
 * @param {number} x X in millimeters.
 * @param {number} y Y in millimeters.
 * @returns {object} Pad.
 */
const padAt = (scene, x, y) =>
    scene.detail.pads.find((pad) => {
        const [padX, padY] = placeOf(scene, pad.x, pad.y)
        return Math.hypot(padX - x, padY - y) < 0.01
    })

/**
 * Returns the outline of a pad in the millimeters of the files.
 * @param {object} scene Scene.
 * @param {object} pad Pad.
 * @returns {number[][][][]} Regions of loops.
 */
const outlineOf = (scene, pad) =>
    pad.outlineRegions.map((loops) =>
        loops.map((loop) =>
            loop.map(([x, y]) => placeOf(scene, pad.x + x, pad.y + y))
        )
    )

test('Pads made of a macro have their own outline', () => {
    const shape = { width: 1.6, height: 0.9, radius: 0.2, angle: 30 }
    const scene = sceneOfTop([
        roundRectMacro,
        roundRect(10, shape),
        'D10*',
        `${at(4, 5)}D03*`
    ])
    const [pad] = scene.detail.pads
    const [[loop], ...others] = outlineOf(scene, pad)
    const radians = (-shape.angle * Math.PI) / 180

    assert.equal(others.length, 0)
    assert.deepEqual(placeOf(scene, pad.x, pad.y), [4, 5])
    assert.equal(pad.rotation, 0)
    for (const [x, y] of loop) {
        // The distance from a rectangle with round corners is known exactly.
        const localX = (x - 4) * Math.cos(radians) - (y - 5) * Math.sin(radians)
        const localY = (x - 4) * Math.sin(radians) + (y - 5) * Math.cos(radians)
        const distance =
            Math.hypot(
                Math.max(Math.abs(localX) - 0.6, 0),
                Math.max(Math.abs(localY) - 0.25, 0)
            ) - shape.radius
        assert.ok(Math.abs(distance) < 0.005, `${x} ${y}: ${distance}`)
    }

    const reach = (axis) =>
        Math.max(...loop.map((corner) => corner[axis])) -
        Math.min(...loop.map((corner) => corner[axis]))
    assert.ok(Math.abs(pad.sizeTopX / MILS_PER_MM - reach(0)) < 0.003)
    assert.ok(Math.abs(pad.sizeTopY / MILS_PER_MM - reach(1)) < 0.003)
})

test('Equal pads share one outline at every place', () => {
    const random = AreaSamples.random(5)
    const scene = sceneOfTop([
        roundRectMacro,
        roundRect(10, { width: 1.2, height: 0.7, radius: 0.175, angle: 17 }),
        'D10*',
        ...Array.from(
            { length: 200 },
            () => `X${random(0, 20000)}Y${random(0, 10000)}D03*`
        )
    ])
    const outlines = new Set(scene.detail.pads.map((pad) => pad.outlineRegions))

    assert.equal(scene.detail.pads.length, 200)
    // Large boards keep the outline once, and viewers build one body for it.
    assert.equal(outlines.size, 1)
    assert.equal([...outlines][0].length, 1)
})

test('Outlines are mirrored with their board, and holes stay in place', () => {
    const scene = sceneOfTop(
        [
            '%AMCorner*4,1,3,-0.5,-0.5,3,-0.5,-0.5,1,-0.5,-0.5,0*%',
            '%ADD10Corner*%',
            'D10*',
            `${at(4, 5)}D03*`
        ],
        { 'sample-PTH.drl': excellon(PLATED, ['T1C0.600'], ['T1', 'X4.0Y5.0']) }
    )
    const [pad, ...others] = scene.detail.pads
    const [[loop]] = outlineOf(scene, pad)
    const via = scene.detail.vias[0]

    assert.equal(others.length, 0)
    assert.deepEqual(
        loop.toSorted((a, b) => a[0] - b[0] || a[1] - b[1]),
        [
            [3.5, 4.5],
            [3.5, 6],
            [7, 4.5]
        ]
    )
    // A pad lies in the middle of its box, its hole where the file puts it.
    assert.deepEqual(placeOf(scene, pad.x, pad.y), [5.25, 5.25])
    assert.deepEqual(
        placeOf(scene, pad.x + pad.holeOffsetX, pad.y + pad.holeOffsetY),
        [4, 5]
    )
    assert.deepEqual(placeOf(scene, via.x, via.y), [4, 5])
})

test('Polygons and apertures with a hole have their own outline', () => {
    const scene = sceneOfTop([
        '%ADD10P,2.000X6X0*%',
        'D10*',
        `${at(4, 5)}D03*`,
        '%ADD11C,2.000X0.800*%',
        'D11*',
        `${at(8, 5)}D03*`,
        '%ADD12R,2.000X1.000X0.500*%',
        'D12*',
        `${at(12, 5)}D03*`
    ])
    const [polygon, ring, frame] = scene.detail.pads.map((pad) =>
        outlineOf(scene, pad)
    )
    const covers = (outline, x, y) =>
        AreaSamples.covers(
            outline.map((loops) => loops.map((loop) => [...loop, loop[0]])),
            x,
            y
        )

    assert.equal(polygon[0][0].length, 6)
    assert.ok(polygon[0][0].some(([x, y]) => x === 5 && y === 5))
    assert.deepEqual(
        [4, 4.35, 4.95].map((x) => covers(polygon, x, 5.01)),
        [true, true, true]
    )
    assert.equal(covers(polygon, 4.9, 5.4), false)
    for (const [outline, x] of [
        [ring, 8],
        [frame, 12]
    ]) {
        assert.equal(outline[0].length, 2)
        assert.equal(covers(outline, x, 5.01), false)
        assert.equal(covers(outline, x + 0.6, 5.01), true)
        assert.equal(covers(outline, x + 1.1, 5.01), false)
    }
})

test('Macros that fill their box and turned apertures need no outline', () => {
    const scene = sceneOfTop([
        '%AMBox*21,1,$1,$2,0,0,$3*%',
        '%ADD10Box,2.000X1.000X90*%',
        'D10*',
        `${at(4, 5)}D03*`,
        '%ADD11R,2.000X1.000*%',
        'D11*',
        '%LR30*%',
        `${at(8, 5)}D03*`,
        '%ADD12O,2.000X1.000*%',
        'D12*',
        `${at(12, 5)}D03*`
    ])
    const [box, rectangle, oval] = scene.detail.pads
    const size = (pad) =>
        [pad.sizeTopX, pad.sizeTopY].map((value) =>
            Number((value / MILS_PER_MM).toFixed(3))
        )

    assert.deepEqual(
        scene.detail.pads.map((pad) => pad.outlineRegions),
        [undefined, undefined, undefined]
    )
    assert.deepEqual(size(box), [1, 2])
    assert.equal(box.rotation, 0)
    // The scene is mirrored, so angles run the other way.
    assert.deepEqual([size(rectangle), rectangle.rotation], [[2, 1], 330])
    assert.deepEqual([size(oval), oval.rotation], [[2, 1], 330])
    assert.equal(oval.hasRoundedRect, true)
})

test('Holes find their pads when a drill file states fewer decimals', () => {
    const scene = sceneOfTop(
        [
            '%ADD10C,1.500*%',
            'D10*',
            `${at(4.243, 5.657)}D03*`,
            `${at(9.899, 2.121)}D03*`
        ],
        {
            'sample-PTH.drl': excellon(
                PLATED,
                ['T1C0.800'],
                ['T1', 'X4.24Y5.66', 'X9.9Y2.12', 'X9.95Y2.12']
            )
        }
    )
    const { pads } = scene.detail

    // The hole beside the pads has no copper of its own.
    assert.deepEqual(
        pads.map((pad) => [Boolean(pad.sizeTopX), Boolean(pad.holeDiameter)]),
        [
            [true, true],
            [true, true],
            [false, true]
        ]
    )
    assert.deepEqual(placeOf(scene, pads[2].x, pads[2].y), [9.95, 2.12])
})

test('Slots state their direction in the axes of the board', () => {
    const slot = ([x, y], angle) => {
        const [dx, dy] = [Math.cos, Math.sin].map(
            (part) => 0.6 * part((angle * Math.PI) / 180)
        )
        return [
            `X${(x - dx).toFixed(3)}Y${(y - dy).toFixed(3)}`,
            `X${(x + dx).toFixed(3)}Y${(y + dy).toFixed(3)}`
        ].join('G85')
    }
    const scene = sceneOfTop(
        [
            '%ADD10O,2.400X1.600*%',
            'D10*',
            '%LR60*%',
            `${at(4, 5)}D03*`,
            '%LR0*%',
            `${at(8, 5)}D03*`
        ],
        {
            'sample-PTH.drl': excellon(
                PLATED,
                ['T1C0.800'],
                ['T1', slot([4, 5], 60), slot([8, 5], 0), slot([12, 5], 60)]
            )
        }
    )
    const turn = (x) => {
        const pad = padAt(scene, x, 5)
        return [pad.rotation, Math.round(pad.holeRotation)]
    }

    assert.deepEqual(turn(4), [300, 300])
    assert.deepEqual(turn(8), [0, 0])
    // A slot without copper.
    assert.deepEqual(turn(12), [0, 300])
    assert.ok(
        scene.detail.pads.every(
            (pad) =>
                pad.holeShape === 2 &&
                Math.abs(pad.holeSlotLength / MILS_PER_MM - 2) < 0.002
        )
    )
})

test('Flashes that clear copper are neither pads nor owners of holes', () => {
    const scene = sceneOfTop(
        [
            'G36*',
            'X1000Y1000D02*',
            'G01*',
            'X9000Y1000D01*',
            'X9000Y9000D01*',
            'X1000Y9000D01*',
            'X1000Y1000D01*',
            'G37*',
            '%LPC*%',
            '%ADD10C,2.000*%',
            'D10*',
            `${at(4, 5)}D03*`,
            '%LPD*%',
            '%ADD11C,1.200*%',
            'D11*',
            `${at(4, 5)}D03*`
        ],
        { 'sample-PTH.drl': excellon(PLATED, ['T1C0.600'], ['T1', 'X4.0Y5.0']) }
    )
    const [pad, ...others] = scene.detail.pads

    assert.equal(others.length, 0)
    assert.ok(Math.abs(pad.sizeTopX / MILS_PER_MM - 1.2) < 0.001)
    assert.ok(pad.holeDiameter > 0)
})

test('Pads, tracks, and holes are bare where the mask of their side is open', () => {
    const pads = [
        '%ADD10C,1.600*%',
        'D10*',
        `${at(2, 5)}D03*`,
        `${at(5, 5)}D03*`,
        '%ADD11C,0.600*%',
        'D11*',
        `${at(8, 5)}D03*`,
        `${at(10, 5)}D03*`
    ]
    const surfacePad = [
        roundRectMacro,
        roundRect(12, { width: 2, height: 1.2, radius: 0.3, angle: 20 }),
        'D12*',
        `${at(10.4, 5.1)}D03*`
    ]
    const opening = (...places) => [
        '%ADD20C,1.700*%',
        'D20*',
        ...places.map((x) => `${at(x, 5)}D03*`)
    ]
    const scene = sceneOf({
        'sample-F_Cu.gbr': gerber('Copper,L1,Top', [
            ...pads,
            ...surfacePad,
            '%ADD13C,0.300*%',
            'D13*',
            'X14000Y2000D02*',
            'X17000Y2000D01*',
            'X14000Y8000D02*',
            'X17000Y8000D01*'
        ]),
        'sample-B_Cu.gbr': gerber('Copper,L2,Bot', pads),
        'sample-F_Mask.gbr': gerber('Soldermask,Top', [
            ...opening(2),
            ...surfacePad,
            '%ADD21R,4.000X1.000*%',
            'D21*',
            'X15500Y8000D03*'
        ]),
        'sample-B_Mask.gbr': gerber('Soldermask,Bot', opening(2, 8)),
        'sample-PTH.drl': excellon(
            PLATED,
            ['T1C0.300', 'T2C0.800'],
            ['T1', 'X8.0Y5.0', 'X10.0Y5.0', 'T2', 'X2.0Y5.0', 'X5.0Y5.0']
        )
    })
    const covered = Object.fromEntries(
        scene.detail.vias.map((via) => [
            placeOf(scene, via.x, via.y)[0],
            [via.isTentingTop, via.isTentingBottom]
        ])
    )
    const bare = (side) =>
        scene.detail.pads
            .filter((pad) => pad[`size${side}X`])
            .map((pad) => [
                placeOf(scene, pad.x, pad.y)[0],
                pad[`has${side}SolderMaskOpening`]
            ])

    // Open on both sides, on none, on the bottom, and in a pad on the top.
    assert.deepEqual(covered, {
        2: [false, false],
        5: [true, true],
        8: [true, false],
        10: [false, true]
    })
    assert.deepEqual(bare('Top'), [
        [2, true],
        [5, false],
        [8, false],
        [10, true],
        [10.4, true]
    ])
    assert.deepEqual(bare('Bottom'), [
        [2, true],
        [5, false],
        [8, true],
        [10, false]
    ])
    assert.deepEqual(
        scene.detail.tracks.map((track) => [
            placeOf(scene, track.x1, track.y1)[1],
            track.solderMaskOpening
        ]),
        [
            [2, undefined],
            [8, true]
        ]
    )
})

test('Silkscreen stays whole over covered pads and vias but not over holes', () => {
    const flashes = [
        '%ADD10R,1.200X1.200*%',
        'D10*',
        ...[3, 6, 9, 12].map((x) => `${at(x, 5)}D03*`)
    ]
    const line = [
        '%ADD10C,0.150*%',
        'D10*',
        `${at(1, 5)}D02*`,
        `${at(14, 5)}D01*`
    ]
    const opening = (...places) => [
        '%ADD20R,1.300X1.300*%',
        'D20*',
        ...places.map((x) => `${at(x, 5)}D03*`)
    ]
    const files = {
        'sample-B_Cu.gbr': gerber('Copper,L2,Bot', flashes),
        'sample-F_Silkscreen.gbr': gerber('Legend,Top', line),
        'sample-B_Silkscreen.gbr': gerber('Legend,Bot', line),
        'sample-PTH.drl': excellon(
            PLATED,
            ['T1C0.400'],
            ['T1', 'X9.0Y5.0', 'X12.0Y5.0']
        )
    }
    // Tells for the middle and the rim of every pad whether it is cut.
    const cutsOf = (scene, side) =>
        [3, 6, 9, 12].map((middle) =>
            [middle, middle + 0.45].map((x) =>
                scene.detail.silkscreen[side].drillCutouts.some((points) => {
                    const loop = points.map((point) =>
                        placeOf(scene, point.x, point.y)
                    )
                    return AreaSamples.covers([[[...loop, loop[0]]]], x, 5.01)
                })
            )
        )
    const masked = sceneOfTop(flashes, {
        ...files,
        'sample-F_Mask.gbr': gerber('Soldermask,Top', opening(3, 9)),
        'sample-B_Mask.gbr': gerber('Soldermask,Bot', opening(6, 12))
    })
    const bare = [true, true]
    const whole = [false, false]
    const drilled = [true, false]

    assert.deepEqual(cutsOf(masked, 'top'), [bare, whole, bare, drilled])
    assert.deepEqual(cutsOf(masked, 'bottom'), [whole, bare, drilled, bare])
    assert.deepEqual(cutsOf(sceneOfTop(flashes, files), 'top'), [
        bare,
        bare,
        bare,
        bare
    ])
})

test('Without mask files all copper is bare', () => {
    const scene = sceneOfTop(['%ADD10C,1.600*%', 'D10*', `${at(4, 5)}D03*`], {
        'sample-PTH.drl': excellon(PLATED, ['T1C0.800'], ['T1', 'X4.0Y5.0'])
    })
    const [via] = scene.detail.vias

    assert.equal('hasTopSolderMaskOpening' in scene.detail.pads[0], false)
    assert.deepEqual([via.isTentingTop, via.isTentingBottom], [false, false])
})

test('Silkscreen keeps away from the outline of pads on its own side', () => {
    const line = [
        '%ADD10C,0.150*%',
        'D10*',
        `${at(5, 5)}D02*`,
        `${at(9, 5)}D01*`
    ]
    const scene = sceneOfTop(
        [
            roundRectMacro,
            roundRect(10, { width: 4, height: 0.8, radius: 0.2, angle: 45 }),
            'D10*',
            `${at(5, 5)}D03*`
        ],
        {
            'sample-F_Silkscreen.gbr': gerber('Legend,Top', line),
            'sample-B_Silkscreen.gbr': gerber('Legend,Bot', line)
        }
    )
    const { top, bottom } = scene.detail.silkscreen
    const isCut = (x, y) =>
        top.drillCutouts.some((points) => {
            const loop = points.map((point) => placeOf(scene, point.x, point.y))
            return AreaSamples.covers([[[...loop, loop[0]]]], x, y)
        })

    assert.equal(isCut(5.01, 5.02), true)
    assert.equal(isCut(6.3, 6.3), true)
    // The box around the turned pad is much larger than the pad.
    assert.equal(isCut(4, 6), false)
    assert.equal(isCut(6, 4), false)
    assert.equal(bottom.drillCutouts.length, 0)
})

test('Only pads and holes near the silkscreen are cut out of it', () => {
    const random = AreaSamples.random(11)
    const place = () => [random(100, 19900) / 1000, random(100, 9900) / 1000]
    const width = 0.15
    const lines = Array.from({ length: 12 }, () => {
        const [x, y] = place()
        const [toX, toY] = [random(-1500, 1500), random(-1500, 1500)]
        return [x, y, x + toX / 1000, y + toY / 1000]
    })
    const [pads, vias] = [300, 200].map((length) =>
        Array.from({ length }, place)
    )
    const scene = sceneOfTop(
        [
            '%ADD10R,0.600X0.300*%',
            'D10*',
            ...pads.map(([x, y]) => `${at(x, y)}D03*`)
        ],
        {
            'sample-F_Silkscreen.gbr': gerber('Legend,Top', [
                `%ADD10C,${width}*%`,
                'D10*',
                ...lines.flatMap(([x1, y1, x2, y2]) => [
                    `${at(x1, y1)}D02*`,
                    `${at(x2, y2)}D01*`
                ])
            ]),
            'sample-PTH.drl': excellon(
                PLATED,
                ['T1C0.300'],
                ['T1', ...vias.map(([x, y]) => `X${x}Y${y}`)]
            )
        }
    )
    const { top, bottom } = scene.detail.silkscreen
    const loops = top.drillCutouts.map((points) =>
        points.map((point) => placeOf(scene, point.x, point.y))
    )
    const isCut = (x, y) =>
        loops.some((loop) => AreaSamples.covers([[[...loop, loop[0]]]], x, y))

    let cut = 0
    for (const [x1, y1, x2, y2] of lines) {
        const length = Math.hypot(x2 - x1, y2 - y1)
        const beside = [(y1 - y2) / length, (x2 - x1) / length]
        for (let part = 0; part <= 1; part += 0.02) {
            for (const side of [-0.49, 0, 0.49]) {
                const x = x1 + part * (x2 - x1) + side * width * beside[0]
                const y = y1 + part * (y2 - y1) + side * width * beside[1]
                const isBare =
                    pads.some(
                        ([padX, padY]) =>
                            Math.abs(x - padX) < 0.3 &&
                            Math.abs(y - padY) < 0.15
                    ) ||
                    vias.some(
                        ([viaX, viaY]) => Math.hypot(x - viaX, y - viaY) < 0.14
                    )
                if (!isBare) continue
                assert.ok(isCut(x, y), `silkscreen on copper at ${x} ${y}`)
                cut += 1
            }
        }
    }
    assert.ok(cut > 50, `${cut} places`)
    // Most of them lie elsewhere, and the other side has no silkscreen.
    assert.ok(loops.length < 150, `${loops.length} cutouts`)
    assert.equal(bottom.drillCutouts.length, 0)
})

test('Tracks end at all holes that they meet', () => {
    const random = AreaSamples.random(3)
    const place = () => [random(0, 20000) / 1000, random(0, 10000) / 1000]
    const holes = Array.from({ length: 60 }, place)
    const tracks = Array.from({ length: 60 }, () => [...place(), ...place()])
    const scene = sceneOfTop(
        [
            '%ADD10C,0.200*%',
            'D10*',
            ...tracks.flatMap(([x1, y1, x2, y2]) => [
                `${at(x1, y1)}D02*`,
                `${at(x2, y2)}D01*`
            ])
        ],
        {
            'sample-PTH.drl': excellon(
                PLATED,
                ['T1C0.500'],
                ['T1', ...holes.map(([x, y]) => `X${x}Y${y}`)]
            )
        }
    )
    const left = scene.detail.tracks.map((track) => [
        ...placeOf(scene, track.x1, track.y1),
        ...placeOf(scene, track.x2, track.y2)
    ])
    const distance = ([x1, y1, x2, y2], x, y) => {
        const length = (x2 - x1) ** 2 + (y2 - y1) ** 2
        const share = ((x - x1) * (x2 - x1) + (y - y1) * (y2 - y1)) / length
        const nearest = Math.min(Math.max(share, 0), 1)
        return Math.hypot(
            x1 + nearest * (x2 - x1) - x,
            y1 + nearest * (y2 - y1) - y
        )
    }
    let cut = 0

    for (const [x1, y1, x2, y2] of tracks) {
        for (let step = 0.5; step < 200; step += 1) {
            const x = x1 + ((x2 - x1) * step) / 200
            const y = y1 + ((y2 - y1) * step) / 200
            // Holes without a pad keep half a track width away.
            const gap = Math.min(
                ...holes.map(([holeX, holeY]) =>
                    Math.hypot(holeX - x, holeY - y)
                )
            )
            if (Math.abs(gap - 0.35) < 0.02) continue
            const isCut = left.every((track) => distance(track, x, y) > 0.005)
            assert.equal(isCut, gap < 0.35, `${x} ${y}`)
            if (isCut) cut += 1
        }
    }
    assert.ok(cut > 200, `${cut} places`)
})
