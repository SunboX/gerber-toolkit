import assert from 'node:assert/strict'
import test from 'node:test'

import { ToolkitLoopbackWorker } from 'circuitjson-toolkit/testing'
import { zipSync } from 'fflate'

import { GerberWorkerClient } from '../src/convergence/GerberWorkerClient.mjs'
import * as toolkit from '../src/index.mjs'
import { GerberProjectLoader } from '../src/legacy-parser.mjs'

const { Parser, ProjectLoader } = toolkit
const ENCODER = new TextEncoder()
const MODEL = Uint8Array.of(0x49, 0x53, 0x4f, 0x2d, 1, 2, 3, 4)

/**
 * Encodes one layer with a single flashed pad.
 * @param {string} x Coordinate digits of the pad.
 * @returns {Uint8Array} Layer bytes.
 */
function layer(x) {
    return ENCODER.encode(
        [
            '%FSLAX24Y24*%',
            '%MOMM*%',
            '%ADD10C,0.100*%',
            'D10*',
            `X${x}Y000000D03*`,
            'M02*'
        ].join('\n')
    )
}

/**
 * Encodes one drill file with a single hole.
 * @returns {Uint8Array} Drill bytes.
 */
function drill() {
    return ENCODER.encode(
        'M48\nMETRIC,TZ\nT01C0.600\n%\nT01\nX050000Y060000\nM30\n'
    )
}

/**
 * Returns the files of one invented fabrication package.
 * @returns {Record<string, Uint8Array>} File bytes by path.
 */
function packageFiles() {
    return {
        'layers/neutral-F_Cu.gtl': layer('001000'),
        'layers/neutral-inner.g1': layer('002000'),
        'neutral-PTH.drl': drill(),
        'models/body.step': MODEL,
        'notes.txt': ENCODER.encode('Invented notes.')
    }
}

/**
 * Changes one payload byte of a member that is stored without compression.
 * @param {Uint8Array} archive Archive bytes.
 * @param {Uint8Array} content Member bytes.
 * @returns {Uint8Array} Archive with one damaged member.
 */
function damage(archive, content) {
    const damaged = archive.slice()
    const offset = damaged.findIndex((_, index) =>
        content.every((value, step) => damaged[index + step] === value)
    )
    assert.ok(offset > 0)
    damaged[offset + content.byteLength - 1] ^= 0xff
    return damaged
}

/**
 * Loads one project together with the native layers.
 * @param {Record<string, any>[]} entries Project entries.
 * @param {Record<string, any>} [options] Common options.
 * @returns {Record<string, any>} Canonical project.
 */
function load(entries, options = {}) {
    return ProjectLoader.load(entries, {
        extensions: ['gerber.native-model'],
        ...options
    })
}

/**
 * Lists the files that a project shows as layers.
 * @param {Record<string, any>} project Canonical project.
 * @returns {string[]} Layer files.
 */
function layers(project) {
    return project.documents[0].extensions.gerber.native.pcb.fabrication.layers.map(
        (row) => row.fileName
    )
}

/**
 * Lists diagnostic rows in short form.
 * @param {{ code: string, severity: string, source: string }[]} rows Diagnostics.
 * @returns {string[]} Code, severity, and source of each row.
 */
function summary(rows) {
    return rows.map(({ code, severity, source }) =>
        [code, severity, source].join(' ')
    )
}

test('an archive holds the same layers and companions as its folder', () => {
    const files = packageFiles()
    const zipped = load([{ name: 'neutral.zip', data: zipSync(files) }], {
        decodeAssets: 'full'
    })
    const folder = load(
        Object.entries(files).map(([name, data]) => ({
            name: `neutral/${name}`,
            data
        })),
        { decodeAssets: 'full' }
    )

    assert.deepEqual(layers(zipped), [
        'neutral/layers/neutral-F_Cu.gtl',
        'neutral/layers/neutral-inner.g1',
        'neutral/neutral-PTH.drl'
    ])
    assert.deepEqual(layers(zipped), layers(folder))
    assert.deepEqual(zipped.documents[0].model, folder.documents[0].model)
    assert.deepEqual(zipped.assets, folder.assets)
    assert.deepEqual(zipped.diagnostics, [])
    assert.equal(zipped.documents[0].source.fileName, 'neutral')
    assert.deepEqual(zipped.source.entryNames, ['neutral.zip'])
    assert.equal(zipped.statistics.entryCount, 1)
    assert.equal(zipped.statistics.expandedEntryCount, 5)
})

test('archives open from every payload type, stored and deflated', async () => {
    for (const level of [0, 6]) {
        const archive = zipSync({ 'one.gtl': layer('001000') }, { level })
        const framed = new Uint8Array(archive.byteLength + 7)
        framed.set(archive, 5)
        for (const data of [
            archive,
            archive.buffer.slice(
                archive.byteOffset,
                archive.byteOffset + archive.byteLength
            ),
            framed.subarray(5, 5 + archive.byteLength)
        ]) {
            const entries = [{ name: 'set/Archive.ZIP', data }]
            assert.equal(ProjectLoader.supports(entries), true)
            const project = await ProjectLoader.loadAsync(entries, {
                extensions: ['gerber.native-model'],
                worker: false
            })
            assert.deepEqual(layers(project), ['set/Archive/one.gtl'])
        }
    }
})

test('a damaged file costs neither the other layers nor its own name', () => {
    const bad = layer('004000')
    const files = { 'good.gtl': layer('001000'), 'bad.gbl': bad }
    const archive = damage(zipSync(files, { level: 0 }), bad)
    const project = load([{ name: 'set.zip', data: archive }])

    assert.deepEqual(layers(project), ['set/good.gtl'])
    assert.deepEqual(summary(project.diagnostics), [
        'ERR_ARCHIVE_INVALID error set/bad.gbl'
    ])
    assert.match(project.diagnostics[0].message, /damaged in its ZIP archive/u)
    assert.equal(project.statistics.failureCount, 1)

    const alone = damage(zipSync({ 'bad.gbl': bad }, { level: 0 }), bad)
    assert.throws(
        () => load([{ name: 'alone.zip', data: alone }]),
        (error) => {
            assert.equal(error.code, 'ERR_ARCHIVE_INVALID')
            assert.equal(error.source, 'alone/bad.gbl')
            assert.deepEqual(summary(error.details.diagnostics), [
                'ERR_ARCHIVE_INVALID error alone/bad.gbl'
            ])
            return true
        }
    )
})

test('a damaged companion is only warned about when its bytes are needed', () => {
    const archive = damage(
        zipSync(
            { 'good.gtl': layer('001000'), 'body.step': MODEL },
            { level: 0 }
        ),
        MODEL
    )
    const entries = [{ name: 'model.zip', data: archive }]

    const metadata = load(entries, { decodeAssets: 'metadata' })
    assert.deepEqual(metadata.diagnostics, [])
    assert.equal(metadata.assets[0].byteLength, MODEL.byteLength)
    const full = load(entries, { decodeAssets: 'full' })
    assert.deepEqual(layers(full), ['model/good.gtl'])
    assert.deepEqual(summary(full.diagnostics), [
        'ERR_ARCHIVE_INVALID warning model/body.step'
    ])
    assert.equal(full.statistics.failureCount, 0)
    assert.equal(full.assets[0].name, 'model/body.step')
    assert.equal(full.assets[0].data, null)
})

test('an unreadable archive is named and leaves the other entries open', () => {
    const valid = zipSync({ 'one.gtl': layer('001000') })
    const crowded = zipSync({
        'a.txt': MODEL,
        'b.txt': MODEL,
        'c.txt': MODEL,
        'one.gtl': layer('001000')
    })
    const cases = [
        ['ERR_ARCHIVE_INVALID', ENCODER.encode('no archive at all')],
        ['ERR_ARCHIVE_INVALID', valid.slice(0, valid.byteLength - 8)],
        ['ERR_ARCHIVE_INVALID', new Uint8Array()],
        ['ERR_ARCHIVE_PATH', zipSync({ '../one.gtl': layer('001000') })],
        ['ERR_ARCHIVE_LIMIT_EXCEEDED', crowded]
    ]
    const options = { archiveLimits: { maxEntries: 3 } }
    for (const [code, data] of cases) {
        const archive = { name: 'set/broken.zip', data }
        const project = load(
            [{ name: 'loose.gtl', data: layer('002000') }, archive],
            { ...options, decodeAssets: 'metadata' }
        )
        assert.deepEqual(layers(project), ['loose.gtl'])
        assert.deepEqual(summary(project.diagnostics), [
            `${code} error set/broken.zip`
        ])
        assert.deepEqual(
            project.assets.map((asset) => asset.name),
            ['set/broken.zip']
        )
        assert.throws(
            () => load([archive], options),
            (error) => {
                assert.equal(error.code, code)
                assert.equal(error.source, 'set/broken.zip')
                assert.deepEqual(summary(error.details.diagnostics), [
                    `${code} error set/broken.zip`
                ])
                return true
            }
        )
    }
})

test('an archive inside an archive stays a closed companion', () => {
    const inner = zipSync({ 'inner.gtl': layer('003000') })
    const data = zipSync({
        'outer.gtl': layer('001000'),
        'more/inner.zip': inner
    })
    const project = load([{ name: 'outer.zip', data }], {
        decodeAssets: 'full'
    })

    assert.deepEqual(layers(project), ['outer/outer.gtl'])
    assert.deepEqual(project.diagnostics, [])
    assert.deepEqual(
        project.assets.map((asset) => [asset.name, asset.data]),
        [['outer/more/inner.zip', inner]]
    )
    assert.equal(
        ProjectLoader.supports([
            { name: 'only.zip', data: zipSync({ 'inner.zip': inner }) }
        ]),
        false
    )
})

test('hidden members are left out and an unpacked copy is used once', () => {
    const data = zipSync({
        'one.gtl': layer('001000'),
        'two.gbl': layer('002000'),
        '__MACOSX/._one.gtl': MODEL,
        '.cache/three.gtl': layer('003000')
    })
    const project = load(
        [
            { name: 'set/copy.zip', data },
            { name: 'set/copy/one.gtl', data: layer('005000') }
        ],
        { decodeAssets: 'full' }
    )

    assert.deepEqual(layers(project), ['set/copy/two.gbl', 'set/copy/one.gtl'])
    assert.deepEqual(project.assets, [])
    assert.deepEqual(project.diagnostics, [])
})

test('fabrication files are recognized by whole commands', () => {
    const fabrication = [
        '%FSLAX24Y24*%\n%MOMM*%\n',
        '%MOIN*%\n',
        '\uFEFF%ADD10C,0.100*%\n',
        'G04 Layer: neutral*\n%FSLAX24Y24*%\n',
        'G04 Layer: neutral*G71*\n',
        'M48\n;DRILL\nMETRIC,TZ\n',
        ';TYPE=PLATED\nM48\n',
        '%\nT01C0.600\n',
        'T1F00S00C0.0118\n'
    ]
    const others = [
        'part,count\n74XX1G04,2\n',
        '(kicad_sch (property "Value" "74XX1G04"))',
        '# T1C2 board\nInvented notes.\n',
        'Q%FS and M48 occur in this text.\n',
        'The header starts with\nM48\nbut this is a manual.\n',
        '%PDF-1.7\n%MOnochrome\n',
        'G04 P500\nG01 X10 Y10 F200\n',
        'T1C2abc4mhX\n',
        ''
    ]
    for (const [texts, expected] of [
        [fabrication, true],
        [others, false]
    ]) {
        for (const text of texts) {
            const bytes = ENCODER.encode(text)
            const member = zipSync({ 'neutral.dat': bytes })
            const label = JSON.stringify(text)
            assert.equal(
                Parser.supports({ fileName: 'neutral.dat', data: bytes }),
                expected,
                label
            )
            assert.equal(
                ProjectLoader.supports([{ name: 'neutral.zip', data: member }]),
                expected,
                label
            )
            assert.equal(
                GerberProjectLoader.canLoadEntries([
                    { name: 'neutral.dat', bytes }
                ]),
                expected,
                label
            )
        }
    }
})

test('support is decided from the start of the files', () => {
    const long = ENCODER.encode(
        '%FSLAX24Y24*%\n%MOMM*%\n' +
            Array.from(
                { length: 4000 },
                (_, step) => `X${step * 7}Y0D02*`
            ).join('\n')
    )
    for (const level of [0, 6]) {
        const archive = zipSync({ 'neutral.dat': long }, { level })
        // The last part of the file is damaged, its start still names it.
        archive.fill(0xff, archive.byteLength - 1200, archive.byteLength - 200)
        const entries = [{ name: 'neutral.zip', data: archive }]
        assert.equal(ProjectLoader.supports(entries), true)
        assert.throws(
            () => load(entries),
            (error) =>
                error?.code === 'ERR_ARCHIVE_INVALID' &&
                error.source === 'neutral/neutral.dat'
        )
    }
})

test('worker loading of an archive matches direct loading', async () => {
    const bad = layer('004000')
    const data = damage(
        zipSync({ ...packageFiles(), 'bad.gbl': bad }, { level: 0 }),
        bad
    )
    const entries = [{ name: 'neutral.zip', data }]
    const options = {
        decodeAssets: 'full',
        extensions: ['gerber.native-model']
    }
    const direct = await ProjectLoader.loadAsync(entries, {
        ...options,
        worker: false
    })
    const original = globalThis.Worker
    GerberWorkerClient.dispose()
    globalThis.Worker = ToolkitLoopbackWorker.constructorFor(toolkit, {
        parse: 0,
        loadProject: 0
    })
    try {
        const worker = await ProjectLoader.loadAsync(entries, {
            ...options,
            worker: true
        })
        assert.deepEqual(summary(worker.diagnostics), [
            'ERR_ARCHIVE_INVALID error neutral/bad.gbl'
        ])
        assert.deepEqual(worker.diagnostics, direct.diagnostics)
        assert.deepEqual(layers(worker), layers(direct))
        assert.deepEqual(worker.assets, direct.assets)
        assert.deepEqual(worker.statistics, direct.statistics)
    } finally {
        GerberWorkerClient.dispose()
        if (original === undefined) delete globalThis.Worker
        else globalThis.Worker = original
    }
})
