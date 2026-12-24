import assert from 'node:assert/strict'
import test from 'node:test'

import { GerberParser } from '../src/legacy-parser.mjs'
import { GerberPcbSvgRenderer } from '../src/legacy-renderers.mjs'
import { PcbScene3dBuilder } from '../src/legacy-scene3d.mjs'
import { Parser } from '../src/parser.mjs'
import { SvgPaths } from './helpers/SvgPaths.mjs'

const MIL = 0.0254

/**
 * Writes one coordinate in millionths of a millimeter.
 * @param {number} value Millimeters.
 * @returns {string} Gerber number.
 */
function number(value) {
    return String(Math.round(value * 1e6))
}

/**
 * Writes a file that draws with a pen of 0.2 mm.
 * @param {string} fileFunction X2 file function.
 * @param {string[]} commands Drawing commands.
 * @returns {Uint8Array} File.
 */
function file(fileFunction, commands) {
    return new TextEncoder().encode(
        [
            `%TF.FileFunction,${fileFunction}*%`,
            '%FSLAX46Y46*%',
            '%MOMM*%',
            '%ADD10C,0.200000*%',
            'D10*',
            ...commands,
            'M02*'
        ].join('\n')
    )
}

/**
 * Returns the point of a circle in one direction.
 * @param {number[]} circle Center and radius.
 * @param {number} degrees Direction.
 * @returns {number[]} Point.
 */
function pointOf([x, y, radius], degrees) {
    const angle = (degrees * Math.PI) / 180
    return [x + radius * Math.cos(angle), y + radius * Math.sin(angle)]
}

/**
 * Draws a part of a circle.
 * @param {number[]} circle Center and radius.
 * @param {number} from Direction of the start in degrees.
 * @param {number} sweep Turn in degrees, positive against the clock.
 * @returns {string[]} Commands.
 */
function arc(circle, from, sweep) {
    const [x1, y1] = pointOf(circle, from)
    const [x2, y2] = pointOf(circle, from + (sweep % 360))
    return [
        `X${number(x1)}Y${number(y1)}D02*`,
        'G75*',
        sweep > 0 ? 'G03*' : 'G02*',
        `X${number(x2)}Y${number(y2)}` +
            `I${number(circle[0] - x1)}J${number(circle[1] - y1)}D01*`,
        'G01*'
    ]
}

/**
 * Draws a rectangle with round corners as four lines and four arcs.
 * @param {number} width Width.
 * @param {number} height Height.
 * @param {number} radius Radius of the corners.
 * @returns {string[]} Commands.
 */
function roundedFrame(width, height, radius) {
    const right = width - radius
    const top = height - radius
    const line = (x1, y1, x2, y2) => [
        `X${number(x1)}Y${number(y1)}D02*`,
        `X${number(x2)}Y${number(y2)}D01*`
    ]
    return [
        ...line(radius, 0, right, 0),
        ...arc([right, radius, radius], 270, 90),
        ...line(width, radius, width, top),
        ...arc([right, top, radius], 0, 90),
        ...line(right, height, radius, height),
        ...arc([radius, top, radius], 90, 90),
        ...line(0, top, 0, radius),
        ...arc([radius, radius, radius], 180, 90)
    ]
}

/**
 * Returns the data of the paths with a class.
 * @param {string} markup Drawing.
 * @param {string} className Class.
 * @returns {string[]} Path data.
 */
function paths(markup, className) {
    return [...markup.matchAll(/<path class="([^"]*)"[^>]* d="([^"]+)"/gu)]
        .filter(([, classes]) => classes.split(' ').includes(className))
        .map(([, , data]) => data)
}

for (const [from, sweep] of [
    [20, 90],
    [20, -90],
    [0, 180],
    [0, -180],
    [30, 180],
    [30, -180],
    [10, 300],
    [10, -300],
    [200, 359],
    [0, 360],
    [45, -360]
]) {
    test(`An arc from ${from} over ${sweep} degrees is drawn on its way`, () => {
        const circle = [10, 20, 3]
        const markup = GerberPcbSvgRenderer.render(
            GerberParser.parseArrayBuffer(
                'sample-F_Silkscreen.gbr',
                file('Legend,Top', arc(circle, from, sweep))
            )
        )

        const drawn = SvgPaths.points(paths(markup, 'gerber-arc')[0])
        const wanted = Array.from({ length: 61 }, (_, step) =>
            pointOf(circle, from + (sweep * step) / 60)
        )
        assert.ok(SvgPaths.deviation(wanted, drawn) < 0.05, 'whole arc')
        assert.ok(SvgPaths.deviation(drawn, wanted) < 0.2, 'nothing else')
    })
}

test('An arc of one quadrant that ends at its start is a dot', () => {
    const document = GerberParser.parseArrayBuffer(
        'sample-F_Silkscreen.gbr',
        file('Legend,Top', [
            'X5000000Y5000000D02*',
            'G74*',
            'G03*',
            'X5000000Y5000000I2000000J0D01*'
        ])
    )
    const markup = GerberPcbSvgRenderer.render(document)

    assert.deepEqual(SvgPaths.points(paths(markup, 'gerber-arc')[0]), [
        [5, 5],
        [5, 5]
    ])
    assert.deepEqual(document.pcb.bounds, {
        minX: 4.9,
        minY: 4.9,
        maxX: 5.1,
        maxY: 5.1
    })
})

test('A drawing is as large as its arcs, not as their circles', () => {
    // A flat arc of a circle with a radius of one meter.
    const markup = GerberPcbSvgRenderer.render(
        GerberParser.parseArrayBuffer(
            'sample-F_Silkscreen.gbr',
            file('Legend,Top', arc([0, -1000, 1000], 89, 2))
        )
    )

    const [, , width, height] = /viewBox="([^"]+)"/u
        .exec(markup)[1]
        .split(' ')
        .map(Number)
    assert.ok(width < 45 && height < 10, `${width} x ${height}`)
})

test('The board keeps its round corners', () => {
    const document = GerberParser.parseArrayBuffer(
        'sample-Edge_Cuts.gbr',
        file('Profile,NP', roundedFrame(40, 30, 6))
    )
    const [surface] = paths(
        GerberPcbSvgRenderer.render(document),
        'gerber-board-fill'
    )

    const middles = [
        [34, 6, 315],
        [34, 24, 45],
        [6, 24, 135],
        [6, 6, 225]
    ].map(([x, y, degrees]) => pointOf([x, y, 6], degrees))
    assert.ok(SvgPaths.deviation(middles, SvgPaths.points(surface)) < 0.06)
    assert.equal(surface.match(/A /gu).length, 4)
})

for (const [name, turns] of [
    ['one circle', [360]],
    ['one circle with the clock', [-360]],
    ['two half circles', [180, 180]]
]) {
    test(`A round board of ${name} has a surface and round cutouts`, async () => {
        const board = [50, 40, 20]
        const hole = [50, 55, 1.6]
        const commands = [board, hole].flatMap((circle) =>
            turns.flatMap((turn, index) => arc(circle, index * 180, turn))
        )
        const bytes = file('Profile,NP', commands)
        const document = GerberParser.parseArrayBuffer(
            'sample-Edge_Cuts.gbr',
            bytes
        )

        const [surface] = paths(
            GerberPcbSvgRenderer.render(document),
            'gerber-board-fill'
        )
        const wanted = [board, hole].flatMap((circle) =>
            Array.from({ length: 72 }, (_, step) => pointOf(circle, step * 5))
        )
        const drawn = SvgPaths.points(surface)
        assert.ok(SvgPaths.deviation(wanted, drawn) < 0.2, 'whole circles')
        assert.ok(SvgPaths.deviation(drawn, wanted) < 0.9, 'nothing else')

        const scene = PcbScene3dBuilder.build(document).board
        assert.ok(Math.abs(scene.widthMil * MIL - 40) < 0.001)
        assert.ok(Math.abs(scene.heightMil * MIL - 40) < 0.001)
        assert.equal(scene.cutouts.length, 1)
        // A scene takes the shorter way between the ends of an arc.
        for (const segment of scene.segments) {
            assert.equal(segment.type, 'arc')
            assert.ok(
                Math.hypot(segment.x2 - segment.x1, segment.y2 - segment.y1) <
                    segment.radius * 1.9
            )
        }

        const { model } = await Parser.parse({
            name: 'sample-Edge_Cuts.gbr',
            data: bytes
        })
        const canonical = model.find(({ type }) => type === 'pcb_board')
        assert.ok(canonical.outline.length >= 72)
        assert.ok(
            canonical.outline.every(
                ({ x, y }) => Math.abs(Math.hypot(x - 50, y - 40) - 20) < 0.001
            )
        )
    })
}

test('Lines that go forth and back enclose no board', () => {
    const line = [
        'X0Y0D02*',
        'X10000000Y0D01*',
        'X0Y0D01*',
        'X0Y10000000D02*',
        'X10000000Y10000000D01*'
    ]
    const document = GerberParser.parseArrayBuffer(
        'sample-Edge_Cuts.gbr',
        file('Profile,NP', line)
    )

    assert.equal(PcbScene3dBuilder.build(document).board.cutouts.length, 0)
})
