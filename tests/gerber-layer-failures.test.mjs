import assert from 'node:assert/strict'
import test from 'node:test'

import { GerberCircuitJsonLayerReport } from '../src/convergence/GerberCircuitJsonLayerReport.mjs'
import { GerberCircuitJsonPhysicalImage } from '../src/convergence/GerberCircuitJsonPhysicalImage.mjs'
import { GerberCircuitJsonProjector } from '../src/convergence/GerberCircuitJsonProjector.mjs'
import { AreaSamples } from './helpers/AreaSamples.mjs'

const REASON = 'Invented failure.'

/**
 * Creates one round pad.
 * @param {number} x Center X.
 * @param {Record<string, any>} [fields] Further fields.
 * @returns {Record<string, any>} Native primitive.
 */
function pad(x, fields = {}) {
    return { type: 'flash', shape: 'circle', diameter: 1, x, y: 0, ...fields }
}

/**
 * Creates one pad whose area cannot be computed.
 * @returns {Record<string, any>} Native primitive.
 */
function brokenPad() {
    return Object.defineProperty(pad(0), 'diameter', {
        /** @returns {never} Always fails. */
        get() {
            throw new Error(REASON)
        }
    })
}

/**
 * Creates one pad that stops the computation of its whole layer.
 * @returns {Record<string, any>} Native primitive.
 */
function brokenExposure() {
    return Object.defineProperty(pad(0), 'polarity', {
        /** @returns {never} Always fails. */
        get() {
            throw new Error(REASON)
        }
    })
}

/**
 * Creates one native layer.
 * @param {string} fileName File name.
 * @param {string} role Native role.
 * @param {Record<string, any>[]} primitives Native primitives.
 * @param {Record<string, any>} [file] X2 file attributes.
 * @returns {Record<string, any>} Native layer.
 */
function layer(fileName, role, primitives, file = undefined) {
    return {
        fileName,
        role,
        side: 'top',
        primitives,
        ...(file ? { attributes: { file } } : {})
    }
}

/**
 * Projects some layers.
 * @param {Record<string, any>[]} layers Native layers.
 * @returns {{ model: Record<string, any>[], diagnostics: Record<string, any>[] }} Rows and diagnostics.
 */
function project(layers) {
    const document = {
        diagnostics: [],
        pcb: {
            bounds: { minX: -5, minY: -5, maxX: 25, maxY: 5 },
            fabrication: { layers }
        }
    }
    const model = GerberCircuitJsonProjector.project(document)
    return { model, diagnostics: document.diagnostics }
}

/**
 * Counts the rows of one type.
 * @param {Record<string, any>[]} model CircuitJSON rows.
 * @param {string} type Row type.
 * @returns {number} Number of rows.
 */
function count(model, type) {
    return model.filter((row) => row.type === type).length
}

const MISSING_AREA = {
    code: 'GERBER_AREA_NOT_COMPUTED',
    severity: 'warning',
    message: `One area of broken.gtl could not be computed and is missing in the CircuitJSON model. ${REASON}`,
    source: 'broken.gtl',
    details: { missingAreaCount: 1 }
}

test('one area that cannot be computed costs only itself', () => {
    const clear = pad(20, { polarity: 'clear' })
    const mask = layer('mask.gts', 'top-solder-mask', [pad(4, { diameter: 2 })])
    const positive = { FilePolarity: 'Positive' }
    const cases = [
        ['separate copper', [], undefined, 'pcb_smtpad', 2],
        ['composed copper', [clear], undefined, 'pcb_copper_pour', 2],
        ['copper below a mask', [], undefined, 'pcb_smtpad', 2, mask],
        ['composed copper below a mask', [clear], undefined, null, 2, mask],
        ['positive copper', [], positive, 'pcb_smtpad', 2],
        ['positive copper beside the board', [pad(25)], positive, null, 3]
    ]
    for (const [name, more, file, type, rows, ...others] of cases) {
        const { model, diagnostics } = project([
            layer(
                'broken.gtl',
                'top-copper',
                [...more, pad(4), brokenPad(), pad(8)],
                file
            ),
            ...others
        ])
        const copper = model.filter((row) =>
            ['pcb_copper_pour', 'pcb_smtpad'].includes(row.type)
        )

        assert.deepEqual(diagnostics.slice(-1), [MISSING_AREA], name)
        assert.equal(copper.length, rows, name)
        if (type) assert.equal(count(model, type), rows, name)
    }
})

test('missing areas of artwork are counted per layer', () => {
    const { model, diagnostics } = project([
        layer('legend.gto', 'top-silkscreen', [
            pad(1),
            brokenPad(),
            pad(4),
            brokenPad()
        ]),
        layer('paste.gtp', 'top-solder-paste', [brokenPad(), pad(4)]),
        layer('ordered.gto', 'top-silkscreen', [
            pad(4),
            brokenPad(),
            pad(20, { polarity: 'clear' })
        ])
    ])

    assert.equal(count(model, 'pcb_silkscreen_circle'), 2)
    assert.equal(count(model, 'pcb_silkscreen_graphic'), 1)
    assert.deepEqual(
        diagnostics.map(({ code, details, source }) => [
            code,
            source,
            details.missingAreaCount
        ]),
        [
            ['GERBER_AREA_NOT_COMPUTED', 'legend.gto', 2],
            ['GERBER_AREA_NOT_COMPUTED', 'paste.gtp', 1],
            ['GERBER_AREA_NOT_COMPUTED', 'ordered.gto', 1]
        ]
    )
    assert.match(diagnostics[0].message, /^2 areas of legend\.gto could/u)
})

test('a layer that fails as a whole leaves the other layers alone', () => {
    const { model, diagnostics } = project([
        layer('broken.gtl', 'top-copper', [pad(4), brokenExposure()]),
        layer('legend.gto', 'top-silkscreen', [pad(4)]),
        { ...layer('other.gbl', 'bottom-copper', [pad(4)]), side: 'bottom' }
    ])

    assert.equal(count(model, 'pcb_board'), 1)
    assert.equal(count(model, 'pcb_silkscreen_circle'), 1)
    assert.deepEqual(
        model
            .filter((row) => row.type === 'pcb_smtpad')
            .map((row) => row.layer),
        ['bottom']
    )
    assert.deepEqual(diagnostics, [
        {
            code: 'GERBER_LAYER_NOT_COMPUTED',
            severity: 'warning',
            message: `The areas of broken.gtl could not be computed and are missing in the CircuitJSON model. ${REASON}`,
            source: 'broken.gtl'
        }
    ])
})

test('a mask that fails is reported once and its copper stays', () => {
    const { model, diagnostics } = project([
        layer('copper.gtl', 'top-copper', [pad(4), pad(8)]),
        layer('broken.gts', 'top-solder-mask', [pad(4), brokenExposure()])
    ])
    const pads = model.filter((row) => row.type === 'pcb_smtpad')

    assert.equal(pads.length, 2)
    // Nothing is known about the mask, so nothing is said about it.
    for (const row of pads) {
        assert.equal('is_covered_with_solder_mask' in row, false)
    }
    assert.deepEqual(
        diagnostics.map(({ code, source }) => [code, source]),
        [['GERBER_LAYER_NOT_COMPUTED', 'broken.gts']]
    )
})

test('a board outline that fails is replaced by the bounds', () => {
    const report = new GerberCircuitJsonLayerReport({ fileName: 'edge.gm1' })
    const board = {
        /** @returns {never} Always fails. */
        get outline() {
            throw new Error(REASON)
        }
    }
    const domain = GerberCircuitJsonPhysicalImage.domain(
        { boards: [board] },
        { pcb: { bounds: { minX: 0, minY: 0, maxX: 4, maxY: 3 } } },
        report
    )

    assert.deepEqual(domain.image, AreaSamples.rectangle(0, 0, 4, 3))
    assert.equal(domain.fallback, true)
    assert.deepEqual(
        report.diagnostics().map(({ code, source }) => [code, source]),
        [['GERBER_AREA_NOT_COMPUTED', 'edge.gm1']]
    )
})

test('a layer without failures reports nothing', () => {
    const { diagnostics } = project([
        layer('copper.gtl', 'top-copper', [pad(4)]),
        layer('mask.gts', 'top-solder-mask', [pad(4)])
    ])

    assert.deepEqual(diagnostics, [])
})
