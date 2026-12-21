import assert from 'node:assert/strict'
import test from 'node:test'

import { GerberCircuitJsonLayerImages } from '../src/convergence/GerberCircuitJsonLayerImages.mjs'
import { GerberCircuitJsonLayerReport } from '../src/convergence/GerberCircuitJsonLayerReport.mjs'
import { GerberCircuitJsonMacroImages } from '../src/convergence/GerberCircuitJsonMacroImages.mjs'
import { GerberCircuitJsonProjector } from '../src/convergence/GerberCircuitJsonProjector.mjs'

/**
 * Creates one round part or pad.
 * @param {number} x Center X.
 * @param {Record<string, any>} [fields] Further fields.
 * @returns {Record<string, any>} Native primitive.
 */
function dot(x, fields = {}) {
    return { type: 'circle', exposure: 'dark', diameter: 1, x, y: 0, ...fields }
}

/**
 * Creates one flash of a macro with its own copy of all parts.
 * @param {number} x Flash X.
 * @param {number[]} parts Center X of every part.
 * @param {Record<string, any>} [transform] Aperture transform.
 * @returns {Record<string, any>} Native primitive.
 */
function macro(x, parts, transform = {}) {
    return {
        type: 'flash',
        shape: 'macro',
        name: 'DOTS',
        primitives: parts.map((part) => dot(part)),
        transform,
        polarity: 'dark',
        x,
        y: 0
    }
}

/**
 * Creates one legend layer.
 * @param {string} fileName File name.
 * @param {Record<string, any>[]} primitives Native primitives.
 * @returns {Record<string, any>} Native layer.
 */
function legend(fileName, primitives) {
    return { fileName, role: 'top-silkscreen', side: 'top', primitives }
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
            bounds: { minX: -5, minY: -5, maxX: 60, maxY: 5 },
            fabrication: { layers }
        }
    }
    const model = GerberCircuitJsonProjector.project(document)
    return { model, diagnostics: document.diagnostics }
}

/**
 * Returns the legend areas without their layer number.
 * @param {Record<string, any>[]} model CircuitJSON rows.
 * @param {number} index Layer index.
 * @returns {Record<string, any>[]} Areas.
 */
function areas(model, index) {
    return model
        .filter((row) =>
            row.pcb_silkscreen_graphic_id?.startsWith(
                `gerber_silkscreen_image_${index}_`
            )
        )
        .map((row) => row.brep_shape)
}

/**
 * Creates primitives that have to be composed.
 * @param {number} from X of the first one.
 * @param {number} count Number of pads.
 * @returns {Record<string, any>[]} Dark pads with a clear one in the first.
 */
function pads(from, count) {
    const pad = (x, fields) =>
        dot(x, { type: 'flash', shape: 'circle', polarity: 'dark', ...fields })
    return [
        ...Array.from({ length: count }, (_, index) => pad(from + index * 2)),
        pad(from, { diameter: 0.5, polarity: 'clear' })
    ]
}

test('a macro is computed once for all of its flashes', () => {
    let computed = 0
    const compose = (parts) => {
        computed += 1
        return [[[[parts.length, 0]]]]
    }
    const get = (...parts) =>
        GerberCircuitJsonMacroImages.get(
            parts.map((x) => dot(x)),
            compose
        )

    GerberCircuitJsonMacroImages.during(() => {
        const image = get(0, 1)
        assert.equal(get(0, 1), image)
        assert.equal(computed, 1)
        // The same sizes at another place are another macro.
        assert.notEqual(get(0, 2), image)
        assert.notEqual(get(0, 1, 2), image)
        assert.equal(get(0, 1), image)
        assert.equal(computed, 3)
    })
    get(0, 1)
    get(0, 1)
    assert.equal(computed, 5)
    // Parts can be changed before the next projection.
    GerberCircuitJsonMacroImages.during(() => get(0, 1))
    assert.equal(computed, 6)
})

test('macro images are dropped after a failed projection', () => {
    assert.throws(
        () =>
            GerberCircuitJsonMacroImages.during(() => {
                GerberCircuitJsonMacroImages.get([dot(0)], () => [])
                throw new Error('Invented failure.')
            }),
        /Invented failure/u
    )
    let computed = 0
    GerberCircuitJsonMacroImages.get([dot(0)], () => {
        computed += 1
        return []
    })
    assert.equal(computed, 1)
})

test('flashes of alike macros keep their own shape and transform', () => {
    const flashes = [
        macro(0, [0, 0.4]),
        macro(10, [0, 0.6]),
        macro(20, [0, 0.4], { rotation: 90 }),
        macro(30, [0, 0.4], { mirror: 'x' }),
        macro(40, [0, 0.4], { scale: 2 }),
        macro(50, [0, 0.4])
    ]
    const together = areas(project([legend('all.gto', flashes)]).model, 0)
    const alone = flashes.flatMap((flash) =>
        areas(project([legend('one.gto', [flash])]).model, 0)
    )

    assert.equal(together.length, flashes.length)
    assert.deepEqual(together, alone)
})

test('layers with the same shapes share their image', () => {
    const layers = [
        legend('first.gto', pads(0, 5)),
        legend('second.gto', pads(0, 5)),
        // Only the last pad differs.
        legend('third.gto', [...pads(0, 5).slice(0, -1), pads(1, 1)[1]])
    ]
    // What a pad means does not change what it looks like.
    layers.forEach(({ fileName, primitives }) => {
        for (const primitive of primitives) {
            primitive.attributes = { object: { C: fileName } }
        }
    })
    const images = new GerberCircuitJsonLayerImages(layers)
    const [first, second, third] = layers.map((layer) =>
        images.get(layer, new GerberCircuitJsonLayerReport(layer))
    )

    assert.equal(second, first)
    assert.notDeepEqual(third, first)

    const { model } = project(layers)
    layers.forEach((layer, index) => {
        assert.deepEqual(areas(model, index), areas(project([layer]).model, 0))
    })
})

test('every one of some equal layers reports its missing areas', () => {
    const broken = () =>
        Object.defineProperty(dot(8, { type: 'flash', shape: 'circle' }), 'y', {
            /** @returns {never} Always fails. */
            get() {
                throw new Error('Invented failure.')
            }
        })
    const layers = ['first.gto', 'second.gto'].map((name) =>
        legend(name, [broken(), ...pads(0, 3)])
    )
    const { diagnostics, model } = project(layers)

    assert.deepEqual(
        diagnostics.map(({ code, source }) => [code, source]),
        [
            ['GERBER_AREA_NOT_COMPUTED', 'first.gto'],
            ['GERBER_AREA_NOT_COMPUTED', 'second.gto']
        ]
    )
    assert.equal(areas(model, 0).length, 3)
    assert.deepEqual(areas(model, 1), areas(model, 0))
})
