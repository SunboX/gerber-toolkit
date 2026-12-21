import assert from 'node:assert/strict'
import test from 'node:test'

import { ProjectLoader } from '../src/project.mjs'
import { AreaSamples } from './helpers/AreaSamples.mjs'

const HEADER = ['%FSLAX46Y46*%', '%MOMM*%', 'G75*']
// Circles have 32 corners in the model, so a side lies up to half a percent of
// the radius inside. Places that near to a border are not compared.
const ROUNDING = 0.0055

const LINES = {
    'longer than wide': { from: [0, 0], to: [10, 0], width: 2 },
    slanted: { from: [4, 3], to: [-5, -2], width: 1.2 },
    upright: { from: [1, 5], to: [1, -5], width: 0.5 },
    'shorter than wide': { from: [1, 1], to: [1.2, 0.9], width: 1 },
    'without a length': { from: [3, -2], to: [3, -2], width: 0.6 }
}

const ARCS = {
    'quarter circle to the left': [5, 0, 90, 1],
    'quarter circle to the right': [5, 0, -90, 1],
    'three quarters of a circle': [3, 200, 270, 2],
    'full circle': [4, 30, 360, 1],
    'full circle with a pen over its center': [0.4, 30, 360, 2],
    'half a circle with a pen over its center': [0.4, 90, -180, 2],
    'short arc with a pen over its center': [0.4, 10, 40, 2],
    'without a radius': [0, 0, 360, 1]
}

/**
 * Writes one coordinate in millionths of a millimeter.
 * @param {number} value Millimeters.
 * @returns {string} Gerber number.
 */
function number(value) {
    return String(Math.round(value * 1e6))
}

/**
 * Describes a straight stroke.
 * @param {{ from: number[], to: number[], width: number }} line Center line and pen.
 * @returns {{ width: number, reach: number, draw: string[], distance: (x: number, y: number) => number }} Stroke.
 */
function straight({ from: [x1, y1], to: [x2, y2], width }) {
    const square = (x2 - x1) ** 2 + (y2 - y1) ** 2
    return {
        width,
        reach: Math.max(...[x1, y1, x2, y2].map(Math.abs)) + width,
        draw: [
            `X${number(x1)}Y${number(y1)}D02*`,
            `G01X${number(x2)}Y${number(y2)}D01*`
        ],
        distance: (x, y) => {
            const along = (x - x1) * (x2 - x1) + (y - y1) * (y2 - y1)
            const share = square ? Math.min(Math.max(along / square, 0), 1) : 0
            return Math.hypot(
                x - x1 - share * (x2 - x1),
                y - y1 - share * (y2 - y1)
            )
        }
    }
}

/**
 * Describes an arc stroke.
 * @param {number} radius Radius of the center line.
 * @param {number} from Angle of the start in degrees.
 * @param {number} sweep Angle of the arc, negative for clockwise.
 * @param {number} width Pen diameter.
 * @param {number[]} [center] Center.
 * @returns {{ width: number, reach: number, draw: string[], distance: (x: number, y: number) => number }} Stroke.
 */
function curved(radius, from, sweep, width, [centerX, centerY] = [0, 0]) {
    const [start, end] = [from, from + sweep].map((degrees) => {
        const angle = (degrees * Math.PI) / 180
        return [
            centerX + Math.cos(angle) * radius,
            centerY + Math.sin(angle) * radius
        ]
    })
    const ends = [start, end]
    return {
        width,
        reach: Math.hypot(centerX, centerY) + radius + width,
        draw: [
            `X${number(start[0])}Y${number(start[1])}D02*`,
            `G0${sweep < 0 ? 2 : 3}X${number(end[0])}Y${number(end[1])}` +
                `I${number(centerX - start[0])}J${number(centerY - start[1])}D01*`
        ],
        distance: (x, y) => {
            const angle = (Math.atan2(y - centerY, x - centerX) * 180) / Math.PI
            const turned = ((angle - from) * Math.sign(sweep) + 1080) % 360
            const side = Math.abs(Math.hypot(x - centerX, y - centerY) - radius)
            return Math.min(
                turned <= Math.abs(sweep) ? side : Infinity,
                ...ends.map(([endX, endY]) => Math.hypot(x - endX, y - endY))
            )
        }
    }
}

/**
 * Writes a layer. A clear dot far beside the artwork makes it an ordered image,
 * so the model holds its computed areas.
 * @param {string[]} apertures Aperture definitions.
 * @param {string[]} body Commands.
 * @returns {string} Gerber text.
 */
function layer(apertures, body) {
    return [
        ...HEADER,
        '%ADD10C,0.1*%',
        ...apertures,
        '%LPC*%',
        'D10*',
        'X-90000000Y-90000000D03*',
        '%LPD*%',
        ...body,
        'M02*'
    ].join('\n')
}

/**
 * Writes the copper and the solder mask of the top side.
 * @param {string[]} copper Copper commands.
 * @param {string[]} mask Commands of the openings.
 * @returns {Record<string, string>} Gerber texts by file name.
 */
function masked(copper, mask) {
    const text = (fileFunction, body) =>
        [...HEADER, `%TF.FileFunction,${fileFunction}*%`, ...body, 'M02*'].join(
            '\n'
        )
    return {
        'invented.gtl': text('Copper,L1,Top', copper),
        'invented.gts': text('Soldermask,Top', mask)
    }
}

/**
 * Loads some layers and returns the rows of their model.
 * @param {Record<string, string>} files Gerber texts by file name.
 * @returns {Record<string, any>[]} Model rows.
 */
function load(files) {
    const project = ProjectLoader.load(
        Object.entries(files).map(([name, data]) => ({ name, data }))
    )
    assert.deepEqual(project.diagnostics, [])
    return project.documents[0].model
}

/**
 * Returns the image of the areas among some rows.
 * @param {Record<string, any>[]} rows Model rows.
 * @returns {number[][][][]} Image with closed rings.
 */
function areas(rows) {
    const ring = ({ vertices }) =>
        [...vertices, vertices[0]].map(({ x, y }) => [x, y])
    return rows
        .filter((row) => row.brep_shape)
        .map(({ brep_shape: shape }) => [
            ring(shape.outer_ring),
            ...shape.inner_rings.map(ring)
        ])
}

/**
 * Compares an image with the shape it stands for, inside and around it.
 * @param {number[][][][]} image Computed image.
 * @param {number} reach Distance of the farthest place from the origin.
 * @param {(x: number, y: number) => number} depth Distance to the border, negative outside.
 * @param {number} slack Places nearer to the border are left out.
 * @returns {void}
 */
function assertShape(image, reach, depth, slack) {
    const frame = AreaSamples.rectangle(-reach, -reach, reach, reach)
    let covered = 0
    for (const [x, y] of AreaSamples.places([frame], 70)) {
        const inside = depth(x, y)
        if (Math.abs(inside) < slack) continue
        if (inside > 0) covered += 1
        assert.equal(
            AreaSamples.covers(image, x, y),
            inside > 0,
            `${x.toFixed(3)}, ${y.toFixed(3)}`
        )
    }
    assert.ok(covered > 0)
}

const STROKES = {
    ...Object.fromEntries(
        Object.entries(LINES).map(([name, line]) => [
            `line ${name}`,
            straight(line)
        ])
    ),
    ...Object.fromEntries(
        Object.entries(ARCS).map(([name, arc]) => [
            `arc, ${name}`,
            curved(...arc)
        ])
    )
}

for (const [name, stroke] of Object.entries(STROKES)) {
    test(`a stroke covers what its round pen draws: ${name}`, () => {
        const text = layer(
            [`%ADD11C,${stroke.width}*%`],
            ['D11*', ...stroke.draw]
        )
        const depth = (x, y) => stroke.width / 2 - stroke.distance(x, y)
        for (const [file, type] of [
            ['invented.gtl', 'pcb_copper_pour'],
            ['invented.gto', 'pcb_silkscreen_graphic']
        ]) {
            const rows = load({ [file]: text }).filter(
                (row) => row.type === type
            )

            assert.equal(rows.length, 1)
            assertShape(
                areas(rows),
                stroke.reach,
                depth,
                stroke.reach * ROUNDING
            )
        }
    })
}

const OVALS = {
    lying: { width: 5, height: 2, turn: 0 },
    standing: { width: 1, height: 4, turn: 0 },
    turned: { width: 5, height: 2, turn: 30 },
    'as long as wide': { width: 3, height: 3, turn: 0 }
}

for (const [name, { width, height, turn }] of Object.entries(OVALS)) {
    test(`an oval pad ends in half circles: ${name}`, () => {
        const rows = load({
            'invented.gtl': layer(
                [`%ADD11O,${width}X${height}*%`],
                [`%LR${turn}*%`, 'D11*', 'X0Y0D03*']
            )
        })
        const radius = Math.min(width, height) / 2
        const angle = ((turn + (width < height ? 90 : 0)) * Math.PI) / 180
        const half = Math.max(width, height) / 2 - radius
        const end = [Math.cos(angle) * half, Math.sin(angle) * half]
        const { distance } = straight({
            from: end.map((value) => -value),
            to: end,
            width: radius * 2
        })

        assertShape(
            areas(rows),
            Math.max(width, height),
            (x, y) => radius - distance(x, y),
            Math.max(width, height) * ROUNDING
        )
    })
}

test('strokes that meet at their ends leave no gap at the corners', () => {
    const corners = [
        [0, 0],
        [6, 0],
        [6, 4],
        [0, 4],
        [0, 0]
    ]
    const lines = corners
        .slice(1)
        .map((to, index) => straight({ from: corners[index], to, width: 1 }))
    const rows = load({
        'invented.gtl': layer(
            ['%ADD11C,1*%'],
            ['D11*', ...lines.flatMap(({ draw }) => draw)]
        )
    }).filter((row) => row.type === 'pcb_copper_pour')

    assert.equal(rows.length, 1)
    assert.equal(rows[0].brep_shape.inner_rings.length, 1)
    assertShape(
        areas(rows),
        8,
        (x, y) => 0.5 - Math.min(...lines.map((line) => line.distance(x, y))),
        0.01
    )
})

test('an opening drawn as a stroke frees the copper under its round ends', () => {
    const opening = straight({ from: [-3, 1], to: [4, -1], width: 2 })
    const rows = load(
        masked(
            [
                'G36*',
                'X-7000000Y-5000000D02*',
                'X7000000Y-5000000D01*',
                'X7000000Y5000000D01*',
                'X-7000000Y5000000D01*',
                'X-7000000Y-5000000D01*',
                'G37*'
            ],
            [`%ADD11C,${opening.width}*%`, 'D11*', ...opening.draw]
        )
    )
    const part = (covered) =>
        areas(rows.filter((row) => row.covered_with_solder_mask === covered))
    const open = (x, y) => opening.width / 2 - opening.distance(x, y)
    const board = (x, y) => Math.min(7 - Math.abs(x), 5 - Math.abs(y))

    assertShape(part(false), 8, open, 0.01)
    assertShape(
        part(true),
        8,
        (x, y) => Math.min(board(x, y), -open(x, y)),
        0.01
    )
})

test('a trace is open where its round end reaches into an opening', () => {
    // The trace starts at the border of the opening. Only its end is inside.
    const trace = straight({ from: [2, 0], to: [6, 0], width: 1 })
    const rows = load(
        masked(
            [`%ADD11C,${trace.width}*%`, 'D11*', ...trace.draw],
            ['%ADD11C,4*%', 'D11*', 'X0Y0D03*']
        )
    )
    const part = (covered) =>
        areas(rows.filter((row) => row.covered_with_solder_mask === covered))
    const drawn = (x, y) => trace.width / 2 - trace.distance(x, y)
    const free = (x, y) => 2 - Math.hypot(x, y)

    assertShape(
        part(false),
        7,
        (x, y) => Math.min(drawn(x, y), free(x, y)),
        0.012
    )
    assertShape(
        part(true),
        7,
        (x, y) => Math.min(drawn(x, y), -free(x, y)),
        0.012
    )
})

test('layers of random strokes cover what the pen left', () => {
    const random = AreaSamples.random(47)
    for (let round = 0; round < 60; round += 1) {
        const strokes = Array.from({ length: random(1, 9) }, () => {
            const place = () => [random(-40, 40) / 10, random(-40, 40) / 10]
            const width = random(1, 25) / 10
            const from = place()
            const stroke =
                random(0, 1) === 0
                    ? straight({
                          from,
                          to: random(0, 5) === 0 ? from : place(),
                          width
                      })
                    : curved(
                          random(1, 30) / 10,
                          random(0, 359),
                          random(5, 360) * (random(0, 1) ? 1 : -1),
                          width,
                          from
                      )
            return { ...stroke, clear: random(0, 3) === 0 }
        })
        const rows = load({
            'invented.gtl': layer(
                strokes.map(
                    ({ width }, index) => `%ADD${index + 11}C,${width}*%`
                ),
                strokes.flatMap(({ clear, draw }, index) => [
                    `%LP${clear ? 'C' : 'D'}*%`,
                    `D${index + 11}*`,
                    ...draw
                ])
            )
        })
        const image = areas(rows)
        const frame = AreaSamples.rectangle(-9, -9, 9, 9)
        for (const [x, y] of AreaSamples.places([frame], 40)) {
            const depths = strokes.map(
                ({ width, distance }) => width / 2 - distance(x, y)
            )
            if (depths.some((depth) => Math.abs(depth) < 0.03)) continue
            // The last stroke over a place decides whether it stays dark.
            const last = depths.findLastIndex((depth) => depth > 0)
            assert.equal(
                AreaSamples.covers(image, x, y),
                last >= 0 && !strokes[last].clear,
                `round ${round}: ${x.toFixed(3)}, ${y.toFixed(3)}`
            )
        }
    }
})
