import assert from 'node:assert/strict'
import test from 'node:test'

import { ProjectLoader } from '../src/project.mjs'
import { GerberPcbSvgRenderer } from '../src/legacy-renderers.mjs'
import { SvgPaint } from './helpers/SvgPaint.mjs'

const CANVAS = ['var(--canvas,#f8f5ef)', '1']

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
const AREAS = ['circle', 'rect', 'polygon', 'region', 'moire', 'thermal']
const CLEARED = ['circle', 'rect', 'polygon', 'region']

/**
 * Writes a layer with a macro pad above a round pad and a track.
 * @param {string} purpose File function.
 * @param {string} [polarity] Polarity of the macro pad.
 * @returns {string} Gerber file.
 */
const artwork = (purpose, polarity = 'D') =>
    [
        `%TF.FileFunction,${purpose}*%`,
        '%FSLAX46Y46*%',
        '%MOMM*%',
        `%AMPARTS*${PARTS.join('*')}*%`,
        '%ADD10PARTS*%',
        '%ADD11C,0.6*%',
        'D11*',
        'X2000000Y4000000D03*',
        'X2000000Y6000000D02*',
        'G01X8000000Y6000000D01*',
        `%LP${polarity}*%`,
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
const STATES = {
    'without a solder mask': { 'made-F_Cu.gtl': TOP },
    'under solder mask': {
        'made-F_Cu.gtl': TOP,
        'made-F_Mask.gts': MASK
    },
    'on the other side': { 'made-B_Cu.gbl': artwork('Copper,L2,Bot') },
    'on the silkscreen': { 'made-F_SilkS.gto': artwork('Legend,Top') }
}

for (const [state, files] of Object.entries(STATES)) {
    test(`The parts of a macro pad ${state} look like other pads`, () => {
        const paint = draw(files)
        const colorOf = (selector, property) => {
            const shapes = paint.find(selector)
            assert.equal(shapes.length, 1, selector)
            return ['', '-opacity'].map((detail) =>
                paint.value(shapes[0], property + detail)
            )
        }
        const pad = colorOf('.gerber-flash-circle', 'fill')

        for (const kind of AREAS) {
            const part = `.gerber-macro-${kind}.gerber-exposure-dark`
            assert.deepEqual(colorOf(part, 'fill'), pad, kind)
        }
        assert.equal(
            colorOf('.gerber-macro-line.gerber-exposure-dark', 'stroke')[0],
            colorOf('.gerber-line', 'stroke')[0]
        )
        for (const kind of CLEARED) {
            const part = `.gerber-macro-${kind}.gerber-exposure-clear`
            assert.deepEqual(colorOf(part, 'fill'), CANVAS, kind)
        }
        assert.deepEqual(
            colorOf('.gerber-macro-line.gerber-exposure-clear', 'stroke'),
            CANVAS
        )
    })
}

test('A macro that clears copper clears it completely', () => {
    const copper = { 'made-F_Cu.gtl': artwork('Copper,L1,Top', 'C') }
    for (const mask of [{}, { 'made-F_Mask.gts': MASK }]) {
        const paint = draw({ ...copper, ...mask })
        const parts = paint.find('.gerber-clear-mask .gerber-macro-primitive')

        assert.equal(parts.length, PARTS.length)
        for (const part of parts) {
            const property = part.tag === 'line' ? 'stroke' : 'fill'
            assert.deepEqual(
                ['', '-opacity'].map((detail) =>
                    paint.value(part, property + detail)
                ),
                ['#000', '1']
            )
        }
    }
})
