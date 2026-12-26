import assert from 'node:assert/strict'
import test from 'node:test'

import { GerberScene3dRounding } from '../src/scene3d/GerberScene3dRounding.mjs'
import { AreaSamples } from './helpers/AreaSamples.mjs'

/**
 * Rounds a number through a text.
 * @param {number} value Number.
 * @returns {number}
 */
const throughText = (value) => Number(value.toFixed(6))

test('Scene numbers are rounded like texts with six decimals', () => {
    const random = AreaSamples.random(5)
    for (const size of [1e-5, 1, 1e3, 1e5, 1e7, 1e12]) {
        for (let index = 0; index < 5000; index += 1) {
            const value = (random(-1e9, 1e9) / 1e9 + random(0, 9) / 1e10) * size
            // A result of -0 stands for the same place as 0.
            assert.ok(
                GerberScene3dRounding.round(value) === throughText(value),
                String(value)
            )
        }
    }
})

test('Numbers halfway between two results are rounded like texts', () => {
    const random = AreaSamples.random(6)
    for (let index = 0; index < 5000; index += 1) {
        const tie = (random(-1e9, 1e9) + 0.5) / 1e6
        for (const value of [tie, tie - 1e-12, tie + 1e-12]) {
            assert.ok(
                GerberScene3dRounding.round(value) === throughText(value),
                String(value)
            )
        }
    }
    for (const value of [NaN, Infinity, -Infinity]) {
        assert.ok(
            Object.is(GerberScene3dRounding.round(value), throughText(value))
        )
    }
})
