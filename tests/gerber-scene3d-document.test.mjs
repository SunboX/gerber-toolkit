import assert from 'node:assert/strict'
import test from 'node:test'

import {
    PcbScene3dBuilder,
    PcbScene3dScenePreparator
} from '../src/legacy-scene3d.mjs'
import { GerberFiles } from './helpers/GerberFiles.mjs'

const { at, excellon, gerber } = GerberFiles

/**
 * Writes a layer with a pad at every second millimeter and a line below them.
 * @param {string} fileFunction X2 file function.
 * @param {number} [size] Size of the pads in millimeters.
 * @returns {string} File.
 */
const pattern = (fileFunction, size = 0.8) =>
    gerber(fileFunction, [
        `%ADD10R,${size}X${size}*%`,
        '%ADD11C,0.200*%',
        'D10*',
        ...[2, 4, 6].map((x) => `${at(x, 5)}D03*`),
        'D11*',
        `${at(2, 4.8)}D02*`,
        `${at(9, 4.8)}D01*`
    ])

const OUTLINE = gerber('Profile,NP', [
    '%ADD10C,0.100*%',
    'D10*',
    `${at(1, 1)}D02*`,
    `${at(12, 1)}D01*`,
    `${at(12, 8)}D01*`,
    `${at(1, 8)}D01*`,
    `${at(1, 1)}D01*`
])
/** Files with everything that a scene shows. */
const SCENE_FILES = {
    'sample-F_Cu.gbr': pattern('Copper,L1,Top'),
    'sample-B_Cu.gbr': pattern('Copper,L4,Bot'),
    'sample-F_Mask.gbr': pattern('Soldermask,Top', 0.9),
    'sample-B_Mask.gbr': pattern('Soldermask,Bot', 0.3),
    'sample-F_Silkscreen.gbr': pattern('Legend,Top', 1),
    'sample-PTH.drl': excellon(
        'Plated,1,4,PTH',
        ['T1C0.300'],
        ['T1', 'X2.0Y5.0', 'X8.0Y3.0']
    )
}
/** Files that only other views show. */
const OTHER_FILES = {
    'sample-In1_Cu.gbr': pattern('Copper,L2,Inr', 3),
    'sample-In2_Cu.gbr': pattern('Copper,L3,Inr', 3),
    'sample-F_Paste.gbr': pattern('Paste,Top', 0.6),
    'sample-F_Fab.gbr': pattern('AssemblyDrawing,Top', 2),
    'sample-User_1.gbr': pattern('Other,User', 2)
}

for (const [name, outline] of [
    ['with an outline', { 'sample-Edge_Cuts.gbr': OUTLINE }],
    ['without an outline', {}]
]) {
    test(`The scene document of a board ${name} makes the same scene`, () => {
        const board = GerberFiles.board({
            ...OTHER_FILES,
            ...outline,
            ...SCENE_FILES
        })
        const before = structuredClone(board)
        const part = PcbScene3dScenePreparator.sceneDocument(board)
        assert.deepEqual(board, before)

        const scene = PcbScene3dBuilder.build(board)
        assert.deepEqual(PcbScene3dBuilder.build(part), scene)
        assert.ok(scene.detail.pads.length > 0)
        assert.ok(scene.detail.silkscreen.top.tracks.length > 0)
        assert.ok(scene.detail.vias.length > 0)

        const layersOf = ({ pcb }) => pcb.fabrication.layers
        const names = Object.keys(OTHER_FILES)
        layersOf(part).forEach((layer, index) => {
            const source = layersOf(board)[index]
            if (!names.includes(layer.fileName)) {
                assert.equal(layer, source)
                return
            }
            // The summary of a scene also names the layers without its shapes.
            assert.deepEqual(layer, { ...source, primitives: [] })
            assert.ok(source.primitives.length > 0)
        })
    })
}

test('A document without Gerber layers is its own scene document', () => {
    for (const document of [null, undefined, {}, { pcb: {} }]) {
        assert.equal(
            PcbScene3dScenePreparator.sceneDocument(document),
            document
        )
    }
})
