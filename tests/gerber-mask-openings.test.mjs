import assert from 'node:assert/strict'
import test from 'node:test'

import { GerberBoundsIndex } from '../src/core/gerber/GerberBoundsIndex.mjs'
import { GerberMaskOpeningClassifier } from '../src/core/gerber/GerberMaskOpeningClassifier.mjs'
import { GerberPcbSvgRenderer } from '../src/legacy-renderers.mjs'
import { GerberFiles } from './helpers/GerberFiles.mjs'

const { at, gerber, layer, roundRect, roundRectMacro } = GerberFiles

/**
 * Creates repeatable random numbers from 0 to 1.
 * @param {number} seed Start value.
 * @returns {() => number}
 */
const createRandom = (seed) => () =>
    (seed = (seed * 48271) % 2147483647) / 2147483647

/**
 * Builds bounds around a center.
 * @param {number} x Center.
 * @param {number} y Center.
 * @param {number} width Width.
 * @param {number} [height] Height.
 * @returns {{ minX: number, minY: number, maxX: number, maxY: number }}
 */
const box = (x, y, width, height = width) => ({
    minX: x - width / 2,
    minY: y - height / 2,
    maxX: x + width / 2,
    maxY: y + height / 2
})

/**
 * Compares the copper of a top side with its solder mask.
 * @param {string[]} copper Commands of the copper file.
 * @param {string[]} openings Commands of the mask file.
 * @returns {boolean[]} Whether every shape of the copper file is bare.
 */
function bareCopper(copper, openings) {
    const top = layer('sample-F_Cu.gbr', gerber('Copper,L1,Top', copper))
    const mask = layer('sample-F_Mask.gbr', gerber('Soldermask,Top', openings))
    const classifier = GerberMaskOpeningClassifier.build([top, mask])
    return top.primitives.map((shape) => classifier.isBare(shape, 'top'))
}

/** Forms of random pads with a check that does not use the library. */
const FORMS = {
    circle: {
        aperture: (code, { width }) => `%ADD${code}C,${width}*%`,
        holds: (x, y, { width }) => Math.hypot(x, y) <= width / 2
    },
    rectangle: {
        aperture: (code, { width, height }) =>
            `%ADD${code}R,${width}X${height}*%`,
        holds: (x, y, { width, height }) =>
            Math.abs(x) <= width / 2 && Math.abs(y) <= height / 2
    },
    oval: {
        aperture: (code, { width, height }) =>
            `%ADD${code}O,${width}X${height}*%`,
        holds: (x, y, { width, height }) => {
            const radius = Math.min(width, height) / 2
            return (
                Math.hypot(
                    Math.max(Math.abs(x) - (width / 2 - radius), 0),
                    Math.max(Math.abs(y) - (height / 2 - radius), 0)
                ) <= radius
            )
        }
    },
    macro: {
        aperture: (code, { width, height }) =>
            roundRect(code, {
                width,
                height,
                radius: Math.min(width, height) / 4
            }),
        holds: (x, y, { width, height }) => {
            const radius = Math.min(width, height) / 4
            return (
                Math.hypot(
                    Math.max(Math.abs(x) - (width / 2 - radius), 0),
                    Math.max(Math.abs(y) - (height / 2 - radius), 0)
                ) <= radius
            )
        }
    }
}

/**
 * Creates a random shape near a place.
 * @param {() => number} random Random numbers.
 * @param {number} spread Largest distance from the place.
 * @returns {{ form: string, width: number, height: number, angle: number, x: number, y: number }}
 */
function randomShape(random, spread) {
    const names = Object.keys(FORMS)
    const size = () => Number((0.4 + 1.6 * random()).toFixed(3))
    const width = size()
    return {
        form: names[Math.floor(random() * names.length)],
        width,
        height: size(),
        angle: Math.floor(random() * 72) * 5,
        x: Number(((random() - 0.5) * 2 * spread).toFixed(3)),
        y: Number(((random() - 0.5) * 2 * spread).toFixed(3))
    }
}

/**
 * Checks whether a random shape covers a place.
 * @param {object} shape Shape.
 * @param {number} x X.
 * @param {number} y Y.
 * @returns {boolean}
 */
function covers(shape, x, y) {
    const radians = (-shape.angle * Math.PI) / 180
    const [dx, dy] = [x - shape.x, y - shape.y]
    return FORMS[shape.form].holds(
        dx * Math.cos(radians) - dy * Math.sin(radians),
        dx * Math.sin(radians) + dy * Math.cos(radians),
        shape
    )
}

test('Shapes near a place are found where a check of all shapes finds them', () => {
    const random = createRandom(11)
    const size = () => (random() < 0.1 ? 30 * random() : 0.1 + 2 * random())
    const place = () => 60 * (random() - 0.4)
    let found = 0

    for (let round = 0; round < 40; round += 1) {
        const entries = [
            ...Array.from({ length: 150 }, () =>
                box(place(), place(), size(), size())
            ),
            // Shapes without a size, and shapes that damaged files put far
            // away, are found as well.
            box(place(), place(), 0),
            box(1e30, 1e30, 0),
            box(-1e9, 1e9, 1)
        ]
        const index = new GerberBoundsIndex([
            ...entries,
            // Damaged files can hold shapes without a place or a size.
            box(NaN, 0, 1),
            box(Infinity, 0, 1),
            box(0, 0, -1)
        ])
        const places = entries.flatMap(({ minX, minY, maxX, maxY }) => [
            box(place(), place(), size(), size()),
            box(place(), place(), 0),
            // Bounds that just touch an entry, and those that just do not.
            ...[0, 1e-9].map((gap) => ({
                minX: maxX + gap,
                minY: maxY,
                maxX: maxX + gap + 1,
                maxY: maxY + 1
            })),
            ...[0, 1e-9].map((gap) => ({
                minX: minX - 1,
                minY: minY - 1,
                maxX: minX,
                maxY: minY - gap
            }))
        ])

        for (const bounds of places) {
            const expected = entries.filter(
                (entry) =>
                    entry.minX <= bounds.maxX &&
                    entry.maxX >= bounds.minX &&
                    entry.minY <= bounds.maxY &&
                    entry.maxY >= bounds.minY
            )
            const near = index.near(bounds)
            assert.equal(near.length, expected.length)
            assert.deepEqual(new Set(near), new Set(expected))
            found += near.length
        }
    }

    assert.ok(found > 20000)
})

test('Shapes elsewhere on the board are not looked at', () => {
    let reads = 0
    const entries = []
    for (let x = 0; x < 100; x += 1) {
        for (let y = 0; y < 100; y += 1) {
            const { minX, ...rest } = box(2 * x, 2 * y, 1)
            entries.push({
                ...rest,
                get minX() {
                    reads += 1
                    return minX
                }
            })
        }
    }
    // One shape crosses the whole board.
    const index = new GerberBoundsIndex([...entries, box(99, 98, 200, 0.5)])

    reads = 0
    for (let x = 0; x < 100; x += 1) {
        for (let y = 0; y < 100; y += 1) {
            const row = y === 49 ? 1 : 0
            assert.equal(index.near(box(2 * x, 2 * y, 0.8)).length, 1 + row)
            assert.equal(index.near(box(2 * x + 1, 2 * y + 1, 0.8)).length, 0)
        }
    }

    // A check of all shapes needs 10000 for every place.
    assert.ok(reads < 12 * 20000, `${reads} shapes for 20000 places`)
})

test('Copper is compared with the mask of its own side', () => {
    const pad = ['%ADD10C,1.000*%', 'D10*', `${at(3, 4)}D03*`]
    const [top, bottom, mask] = [
        layer('sample-F_Cu.gbr', gerber('Copper,L1,Top', pad)),
        layer('sample-B_Cu.gbr', gerber('Copper,L2,Bot', pad)),
        layer('sample-F_Mask.gbr', gerber('Soldermask,Top', pad))
    ]
    const layers = [top, bottom, mask]
    const isBare = (drawn, { primitives }, side) =>
        GerberMaskOpeningClassifier.build(layers, drawn).isBare(
            primitives[0],
            side
        )

    assert.equal(isBare(undefined, top, 'top'), true)
    assert.equal(isBare(undefined, bottom, 'bottom'), false)
    assert.equal(isBare([top], top, 'top'), true)
    assert.equal(isBare([mask], top, 'top'), false)

    const classifier = GerberMaskOpeningClassifier.build(layers, [])
    assert.equal(classifier.hasMask('top'), true)
    assert.equal(classifier.hasMask('bottom'), false)
    assert.equal(classifier.hasMask('both'), true)
})

test('A mask file without openings covers its whole side', () => {
    const copper = layer(
        'sample-F_Cu.gbr',
        gerber('Copper,L1,Top', ['%ADD10C,1.000*%', 'D10*', 'X0Y0D03*'])
    )
    const mask = layer('sample-F_Mask.gbr', gerber('Soldermask,Top', []))
    const classifier = GerberMaskOpeningClassifier.build([copper, mask])

    assert.equal(classifier.hasMask('top'), true)
    assert.equal(classifier.isBare(copper.primitives[0], 'top'), false)
    assert.equal(
        classifier.isOpenOver({ x: 0, y: 0, diameter: 0.5 }, 'top'),
        false
    )
})

test('Pads of any form are bare where most of them lies in openings', () => {
    const random = createRandom(23)
    const cases = Array.from({ length: 400 }, () => {
        const pad = randomShape(random, 0)
        const isAlike = random() < 0.5
        const opening = isAlike
            ? {
                  ...pad,
                  width: Number((pad.width * (0.4 + random())).toFixed(3)),
                  height: Number((pad.height * (0.4 + random())).toFixed(3))
              }
            : randomShape(random, 0.9)
        return {
            pad,
            openings: [opening, ...(isAlike ? [] : [randomShape(random, 1.2)])]
        }
    })
    // Every pad has a place of its own.
    const write = (select) => {
        let code = 10
        const commands = [roundRectMacro]
        cases.forEach((entry, index) => {
            for (const shape of select(entry)) {
                commands.push(
                    FORMS[shape.form].aperture(code, shape),
                    `%LR${shape.angle}*%`,
                    `D${code}*`,
                    `${at((index % 20) * 10 + shape.x, Math.floor(index / 20) * 10 + shape.y)}D03*`
                )
                code += 1
            }
        })
        return commands
    }
    const bare = bareCopper(
        write(({ pad }) => [pad]),
        write(({ openings }) => openings)
    )
    const seen = { true: 0, false: 0 }

    cases.forEach(({ pad, openings }, index) => {
        let inside = 0
        let open = 0
        for (let x = -1.5; x <= 1.5; x += 0.0317) {
            for (let y = -1.5; y <= 1.5; y += 0.0317) {
                if (!covers(pad, x, y)) continue
                inside += 1
                if (openings.some((shape) => covers(shape, x, y))) open += 1
            }
        }
        const share = open / inside
        // Too close to call for the places of this check.
        if (Math.abs(share - 0.5) < 0.03) return
        assert.equal(
            bare[index],
            share > 0.5,
            `${JSON.stringify({ pad, openings })} is ${share} open`
        )
        seen[bare[index]] += 1
    })

    assert.ok(seen.true > 100 && seen.false > 100, JSON.stringify(seen))
})

test('Pads are compared with openings of any form', () => {
    const pad = (width, height = width) => [
        `%ADD10R,${width}X${height}*%`,
        'D10*',
        'X0Y0D03*'
    ]
    const area = (...corners) => [
        'G36*',
        `${at(...corners[0])}D02*`,
        ...[...corners.slice(1), corners[0]].map(([x, y]) => `${at(x, y)}D01*`),
        'G37*'
    ]
    const star = [0, 2, 4, 1, 3].map((index) => {
        const angle = Math.PI / 2 + (index * 2 * Math.PI) / 5
        return [2 * Math.cos(angle), 2 * Math.sin(angle)]
    })
    // Two legs hold the corners of the pad, and mask lies between them.
    const legs = [
        [-1.5, -1.5],
        [1.5, -1.5],
        [1.5, 1.5],
        [0.45, 1.5],
        [0.45, -1.4],
        [-0.45, -1.4],
        [-0.45, 1.5],
        [-1.5, 1.5]
    ]
    const square = [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1]
    ]
    const ring = ['%AMRING*1,1,3,0,0*1,0,0.9,0,0*%', '%ADD20RING*%']

    for (const [copper, openings, expected] of [
        [pad(1), area(...square), true],
        [pad(1), area(...square.toReversed()), true],
        [pad(1), pad(1), true],
        [pad(1), pad(0.72), true],
        [pad(1), pad(0.7), false],
        [pad(1), area(...legs), false],
        [pad(0.6), area(...star), true],
        [pad(1), [...ring, 'D20*', 'X0Y0D03*'], false],
        [pad(1.4), [...ring, 'D20*', 'X0Y0D03*'], true]
    ]) {
        assert.deepEqual(
            bareCopper(copper, openings),
            [expected],
            openings.join(' ')
        )
    }
})

test('Tracks and areas are bare only when openings hold all of them', () => {
    const track = ['%ADD10C,0.500*%', 'D10*', 'X0Y0D02*', 'X6000Y2000D01*']
    const area = [
        'G36*',
        'X0Y0D02*',
        'G01*',
        'X4000Y0D01*',
        'X4000Y3000D01*',
        'X0Y0D01*',
        'G37*'
    ]
    const arc = [
        '%ADD10C,0.500*%',
        'D10*',
        'X3000Y0D02*',
        'G03*',
        'X0Y3000I-3000J0D01*'
    ]
    const wider = (commands, width) => [
        `%ADD10C,${width}*%`,
        ...commands.slice(1)
    ]
    const boxes = (...list) => [
        ...list.map(
            ([, , width, height], index) =>
                `%ADD${20 + index}R,${width}X${height}*%`
        ),
        ...list.flatMap(([x, y], index) => [
            `D${20 + index}*`,
            `${at(x, y)}D03*`
        ])
    ]

    for (const [copper, openings, expected] of [
        // The mask often has the size of its copper or is a little larger.
        [track, track, true],
        [track, wider(track, '0.700'), true],
        [track, wider(track, '0.300'), false],
        [arc, arc, true],
        [arc, wider(arc, '0.700'), true],
        [arc, wider(arc, '0.300'), false],
        [area, area, true],
        [area, boxes([2, 1.5, 4.2, 3.2]), true],
        [area, boxes([1.5, 1.5, 3, 4]), false],
        // Two openings that meet, and two with a gap.
        [track, boxes([1, 1, 4, 6], [5, 1, 4, 6]), true],
        [track, boxes([1, 1, 3.9, 6], [5, 1, 3.9, 6]), false],
        // The box around the openings holds the track, the openings do not.
        [track, boxes([0, 2, 1, 5], [6, 1, 1, 5], [3, -1, 7, 0.5]), false],
        [track, boxes([20, 20, 4, 4]), false]
    ]) {
        assert.deepEqual(
            bareCopper(copper, openings),
            [expected],
            openings.join(' ')
        )
    }
})

test('Mask that is drawn again over an opening covers its copper', () => {
    const pads = [
        '%ADD10C,1.000*%',
        'D10*',
        `${at(0, 0)}D03*`,
        `${at(3, 0)}D03*`,
        `${at(6, 0)}D03*`
    ]
    const opening = [
        '%ADD20R,10.000X3.000*%',
        'D20*',
        `${at(3, 0)}D03*`,
        '%LPC*%',
        '%ADD21R,2.000X2.000*%',
        'D21*',
        `${at(3, 0)}D03*`,
        '%LPD*%'
    ]

    assert.deepEqual(bareCopper(pads, opening), [true, false, true])
})

test('Parts of a block are compared where their block lies', () => {
    const block = [
        '%ABD12*%',
        '%ADD10C,0.800*%',
        'D10*',
        `${at(2, 0)}D03*`,
        '%AB*%',
        '%LR90*%',
        'D12*',
        `${at(10, 10)}D03*`,
        '%LR0*%'
    ]
    const copper = layer('sample-F_Cu.gbr', gerber('Copper,L1,Top', block))
    const isBare = (x, y) => {
        const mask = layer(
            'sample-F_Mask.gbr',
            gerber('Soldermask,Top', [
                '%ADD10C,1.000*%',
                'D10*',
                `${at(x, y)}D03*`
            ])
        )
        return GerberMaskOpeningClassifier.build([copper, mask]).isBare(
            copper.primitives[0].primitives[0],
            'top'
        )
    }

    // The block is turned, so its pad lies above the place of the flash.
    assert.equal(isBare(10, 12), true)
    assert.equal(isBare(12, 10), false)
})

test('Holes are open where the mask leaves most of them open', () => {
    const mask = layer(
        'sample-B_Mask.gbr',
        gerber('Soldermask,Bot', [
            '%ADD10R,2.000X1.000*%',
            'D10*',
            `${at(5, 5)}D03*`
        ])
    )
    const classifier = GerberMaskOpeningClassifier.build([mask])
    const isOpen = (x, y, diameter, side = 'bottom') =>
        classifier.isOpenOver({ x, y, diameter }, side)

    assert.equal(isOpen(5, 5, 0.6), true)
    assert.equal(isOpen(5.8, 5, 0.6), true)
    assert.equal(isOpen(6.1, 5, 0.6), false)
    assert.equal(isOpen(5, 8, 0.6), false)
    // Without a mask file there is no opening either.
    assert.equal(isOpen(5, 5, 0.6, 'top'), false)
})

test('Damaged shapes leave the other copper alone', () => {
    const copper = layer(
        'sample-F_Cu.gbr',
        gerber('Copper,L1,Top', ['%ADD10C,1.000*%', 'D10*', 'X0Y0D03*'])
    )
    const mask = structuredClone({ ...copper, role: 'top-soldermask' })
    const empty = [
        { type: 'flash', shape: 'macro', x: 0, y: 0, primitives: [{}] },
        { type: 'region', points: [] },
        {}
    ]
    const damaged = [
        ...empty,
        { type: 'flash', shape: 'circle', x: NaN, y: 0, diameter: NaN },
        { type: 'line', x1: 1e30, y1: 0, x2: 1e30, y2: 0, width: 1 },
        { type: 'line', x1: 0, y1: 0, x2: Infinity, y2: 0, width: 1 },
        null
    ]
    copper.primitives.push(...damaged)
    mask.primitives.push(...structuredClone(damaged))

    const classifier = GerberMaskOpeningClassifier.build([copper, mask])
    assert.deepEqual(
        copper.primitives
            .slice(0, 1 + empty.length)
            .map((shape) => classifier.isBare(shape, 'top')),
        [true, false, false, false]
    )
})

test('Drawings show macro pads in openings as bare copper', () => {
    const pad = (expansion, x) => [
        roundRect(10, {
            width: 1.6 + 2 * expansion,
            height: 0.9 + 2 * expansion,
            radius: 0.2 + expansion,
            angle: 45
        }),
        'D10*',
        ...x.map((place) => `${at(place, 0)}D03*`)
    ]
    const markup = GerberPcbSvgRenderer.render(
        GerberFiles.board({
            'sample-F_Cu.gbr': gerber('Copper,L1,Top', [
                roundRectMacro,
                ...pad(0, [2, 6])
            ]),
            'sample-F_Mask.gbr': gerber('Soldermask,Top', [
                roundRectMacro,
                ...pad(0.05, [6])
            ])
        }),
        { side: 'top' }
    )

    assert.deepEqual(
        [...markup.matchAll(/pcb-copper--mask-(open|covered)[^>]*"/gu)].map(
            ([, state]) => state
        ),
        ['covered', 'open']
    )
})
