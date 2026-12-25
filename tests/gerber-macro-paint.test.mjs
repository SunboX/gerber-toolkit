import assert from 'node:assert/strict'
import test from 'node:test'

import { ProjectLoader } from '../src/project.mjs'
import { GerberPcbSvgRenderer } from '../src/legacy-renderers.mjs'
import { SvgPaint } from './helpers/SvgPaint.mjs'

// Every kind of part side by side, then parts that clear some of them.
const PARTS = [
    '1,1,0.6,0,0',
    '21,1,0.6,0.6,1,0,0',
    '5,1,6,2,0,0.6,0',
    '4,1,3,2.7,-0.3,3.3,-0.3,3,0.3,2.7,-0.3,0',
    '6,4,0,0.6,0.1,0.1,2,0.02,0.7,0',
    '7,5,0,0.6,0.3,0.1,0',
    '20,1,0.4,5.8,0,6.2,0,0',
    '1,0,0.2,0,0',
    '21,0,0.2,0.2,1,0,0',
    '5,0,6,2,0,0.2,0',
    '4,0,3,2.9,-0.1,3.1,-0.1,3,0.1,2.9,-0.1,0',
    '20,0,0.1,5.8,0,6.2,0,0'
]
/**
 * Writes a layer with a macro pad above a round pad and a track.
 * @param {string} purpose File function.
 * @param {boolean} [isClear] Whether they clear a part of an area.
 * @returns {string} Gerber file.
 */
const artwork = (purpose, isClear = false) =>
    [
        `%TF.FileFunction,${purpose}*%`,
        '%FSLAX46Y46*%',
        '%MOMM*%',
        `%AMPARTS*${PARTS.join('*')}*%`,
        '%ADD10PARTS*%',
        '%ADD11C,0.6*%',
        ...(isClear ? AREA : []),
        'D11*',
        'X2000000Y4000000D03*',
        'X2000000Y6000000D02*',
        'G01X8000000Y6000000D01*',
        'D10*',
        'X2000000Y2000000D03*',
        'M02*'
    ].join('\n')

/**
 * Draws a board from the top and reads how it looks.
 * @param {{ [name: string]: string }} files Contents by name.
 * @returns {SvgPaint}
 */
const draw = (files) => {
    const { documents } = ProjectLoader.load(
        Object.entries(files).map(([name, data]) => ({ name, data })),
        { extensions: ['gerber.native-model'] }
    )
    const board = documents[0].extensions.gerber.native
    return new SvgPaint(GerberPcbSvgRenderer.render(board, { side: 'top' }))
}

const TOP = artwork('Copper,L1,Top')
// A solder mask whose only opening is too small for the copper.
const MASK = [
    '%TF.FileFunction,Soldermask,Top*%',
    '%FSLAX46Y46*%',
    '%MOMM*%',
    '%ADD10C,0.1*%',
    'D10*',
    'X9000000Y9000000D03*',
    'M02*'
].join('\n')
const AREA = [
    'G36*',
    'X0Y0D02*',
    'X9000000D01*',
    'Y9000000D01*',
    'X0D01*',
    'Y0D01*',
    'G37*',
    '%LPC*%'
]
const STATES = {
    'without a solder mask': { 'made-F_Cu.gtl': TOP },
    'under solder mask': {
        'made-F_Cu.gtl': TOP,
        'made-F_Mask.gts': MASK
    },
    'on the other side': { 'made-B_Cu.gbl': artwork('Copper,L2,Bot') },
    'on the silkscreen': { 'made-F_SilkS.gto': artwork('Legend,Top') }
}

/**
 * Reads how the only shape with a selector is filled.
 * @param {SvgPaint} paint Drawing.
 * @param {string} selector Classes of the shape.
 * @returns {{ tag: string, fill: string[] }} Its element, color, and opacity.
 */
const lookOf = (paint, selector) => {
    const shapes = paint.find(selector)
    assert.equal(shapes.length, 1, selector)
    const [shape] = shapes
    return {
        tag: shape.tag,
        fill: ['fill', 'fill-opacity'].map((name) => paint.value(shape, name))
    }
}

for (const [state, files] of Object.entries(STATES)) {
    test(`A macro pad ${state} looks like other pads`, () => {
        const paint = draw(files)
        const pad = lookOf(paint, '.gerber-flash-macro')

        // The parts of one shape can have neither seams nor other colors.
        assert.equal(pad.tag, 'path')
        assert.deepEqual(pad.fill, lookOf(paint, '.gerber-flash-circle').fill)
    })
}

test('What clears copper is black in its mask, also under solder mask', () => {
    const copper = { 'made-F_Cu.gtl': artwork('Copper,L1,Top', true) }
    for (const mask of [{}, { 'made-F_Mask.gts': MASK }]) {
        const paint = draw({ ...copper, ...mask })
        for (const kind of ['flash-macro', 'flash-circle', 'line']) {
            const [shape, ...others] = paint.find(
                `.gerber-clear-mask .gerber-${kind}`
            )
            const property = kind === 'line' ? 'stroke' : 'fill'

            assert.equal(others.length, 0)
            assert.equal(paint.value(shape, property), '#000', kind)
            assert.equal(paint.value(shape, `${property}-opacity`), '1', kind)
        }
    }
})
