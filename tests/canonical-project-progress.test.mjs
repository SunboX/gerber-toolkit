import assert from 'node:assert/strict'
import test from 'node:test'

import { ToolkitLoopbackWorker } from 'circuitjson-toolkit/testing'
import { zipSync } from 'fflate'

import { GerberWorkerClient } from '../src/convergence/GerberWorkerClient.mjs'
import { Parser } from '../src/parser.mjs'
import { ProjectLoader } from '../src/project.mjs'

const ENCODER = new TextEncoder()

/**
 * Encodes a layer with many traces.
 * @param {number} count Number of traces.
 * @returns {Uint8Array}
 */
function layer(count) {
    return ENCODER.encode(
        [
            '%FSLAX24Y24*%',
            '%MOMM*%',
            '%ADD10C,0.100*%',
            'D10*',
            ...Array.from({ length: count }, (_, index) => {
                const y = String((index % 900) * 100).padStart(6, '0')
                return `X010000Y${y}D02*\nX020000Y${y}D01*`
            }),
            'M02*'
        ].join('\n')
    )
}

/**
 * Returns the files of one invented fabrication package.
 * @param {number} count Number of traces on the copper layers.
 * @returns {Record<string, Uint8Array>} File bytes by path.
 */
function packageFiles(count) {
    return {
        'made-F_Cu.gtl': layer(count),
        'made-B_Cu.gbl': layer(count),
        'made-F_Mask.gts': layer(count / 10),
        'made-F_Silk.gto': layer(count / 10)
    }
}

/**
 * Loads files and collects the rows about their documents.
 * @param {Record<string, Uint8Array>} files File bytes by path.
 * @param {Record<string, any>} [options] Loader options.
 * @returns {Promise<{ project: Record<string, any>, rows: Record<string, any>[] }>}
 */
async function load(files, options = {}) {
    const rows = []
    const project = await ProjectLoader.loadAsync(entriesOf(files), {
        worker: false,
        documentProgress: true,
        onProgress: (row) => rows.push(row),
        ...options
    })

    return { project, rows: rows.filter(({ stage }) => stage === 'project') }
}

/**
 * Turns files into project entries.
 * @param {Record<string, Uint8Array>} files File bytes by path.
 * @returns {{ name: string, data: Uint8Array }[]}
 */
function entriesOf(files) {
    return Object.entries(files).map(([name, data]) => ({ name, data }))
}

/**
 * Sets a clock on which every report comes late enough for a row.
 * @param {import('node:test').TestContext} t Running test.
 * @returns {void}
 */
function hastenClock(t) {
    let now = 0
    t.mock.method(Date, 'now', () => (now += 50))
}

for (const [name, files, prefix] of [
    ['a package', packageFiles(3000), ''],
    ['an archive', { 'made.zip': zipSync(packageFiles(3000)) }, 'made/']
]) {
    test(`${name} tells how far its files and the board are`, async (t) => {
        const expected = ProjectLoader.load(entriesOf(files))
        hastenClock(t)
        const { project, rows } = await load(files)

        assert.deepEqual(project, expected)
        assert.equal(project.documents.length, 1)

        // First every file is read, then all of them become one board.
        const steps = rows
            .filter(({ document }) => document)
            .map(({ document, detail }) => document.phase + ' ' + detail)
        const boardName = project.documents[0].source.fileName
        assert.deepEqual(
            [...new Set(steps)],
            [
                ...Object.keys(packageFiles(1)).map(
                    (fileName) => 'decode ' + prefix + fileName
                ),
                'adapt ' + boardName,
                'validate ' + boardName
            ]
        )

        // The large layers are most of the reading.
        const { total } = rows[0].work
        const done = rows
            .filter(({ document, detail }) => !document && detail)
            .map(({ work }) => work.completed)
        assert.equal(done.length, 4)
        assert.ok(done[1] > 0.8 * done[3])
        assert.ok(done[3] < 0.5 * total)

        const ways = rows.slice(1).map(({ work }, index) => {
            assert.equal(work.total, total)
            return (work.completed - rows[index].work.completed) / total
        })
        assert.ok(rows.length > 60, rows.length + ' rows')
        assert.ok(Math.min(...ways) >= 0)
        assert.ok(Math.max(...ways) < 0.25, ways.join(' '))
    })
}

test('a file that cannot be read counts as done', async () => {
    const files = { ...packageFiles(10), 'broken.gbs': new Uint8Array() }
    const { rows } = await load(files)
    const read = rows.filter(({ document, detail }) => !document && detail)

    assert.equal(read.length, 5)
    assert.ok(read.at(-1).work.completed > read.at(-2).work.completed)
})

test('the rows stay as they were without the request', async () => {
    const { rows } = await load(packageFiles(10), {
        documentProgress: undefined
    })

    assert.equal(rows.length, 5)
    assert.ok(rows.every((row) => !('document' in row) && !('work' in row)))
})

test('a worker passes the steps of a package on', async () => {
    const original = globalThis.Worker
    GerberWorkerClient.dispose()
    globalThis.Worker = ToolkitLoopbackWorker.constructorFor(
        { Parser, ProjectLoader },
        { parse: 0, loadProject: 0 }
    )
    try {
        const { project, rows } = await load(packageFiles(10), {
            worker: true
        })
        const phases = rows
            .filter(({ document }) => document)
            .map(({ document }) => document.phase)

        assert.equal(project.documents.length, 1)
        assert.deepEqual([...new Set(phases)], ['decode', 'adapt', 'validate'])
        assert.ok(rows.at(-1).work.completed > 0)
    } finally {
        GerberWorkerClient.dispose()
        if (original === undefined) delete globalThis.Worker
        else globalThis.Worker = original
    }
})
