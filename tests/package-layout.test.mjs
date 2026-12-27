import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const root = new URL('../', import.meta.url)

/**
 * Reads a package-relative UTF-8 file.
 * @param {string} path Package-relative path.
 * @returns {Promise<string>}
 */
async function readPackageFile(path) {
    return readFile(new URL(path, root), 'utf8')
}

test('package exposes gerber parser and renderer entrypoints', async () => {
    const raw = await readPackageFile('package.json')
    const pkg = JSON.parse(raw)

    assert.equal(pkg.name, 'gerber-toolkit')
    assert.equal(pkg.type, 'module')
    assert.equal(pkg.exports['.'], './src/index.mjs')
    assert.equal(pkg.exports['./parser'], './src/parser.mjs')
    assert.equal(pkg.exports['./project'], './src/project.mjs')
    assert.equal(pkg.exports['./renderers'], './src/renderers.mjs')
    assert.equal(pkg.exports['./scene3d'], './src/scene3d.mjs')
    assert.equal(pkg.exports['./extensions'], './src/extensions.mjs')
    assert.equal(pkg.scripts.test, 'node --test')
})

test('package publishes the 0.4.23 release with its historical notes', async () => {
    const [
        rawPackage,
        readme,
        v020,
        v030,
        v040,
        v041,
        v042,
        v043,
        v044,
        v045,
        v046,
        v047,
        v048,
        v049,
        v0410,
        v0411,
        v0412,
        v0413,
        v0414,
        v0415,
        v0416,
        v0417,
        v0418,
        v0419,
        v0420,
        v0421,
        v0422,
        v0423
    ] = await Promise.all([
        readPackageFile('package.json'),
        readPackageFile('README.md'),
        readPackageFile('docs/release-notes-v0.2.0.md'),
        readPackageFile('docs/release-notes-v0.3.0.md'),
        readPackageFile('docs/release-notes-v0.4.0.md'),
        readPackageFile('docs/release-notes-v0.4.1.md'),
        readPackageFile('docs/release-notes-v0.4.2.md'),
        readPackageFile('docs/release-notes-v0.4.3.md'),
        readPackageFile('docs/release-notes-v0.4.4.md'),
        readPackageFile('docs/release-notes-v0.4.5.md'),
        readPackageFile('docs/release-notes-v0.4.6.md'),
        readPackageFile('docs/release-notes-v0.4.7.md'),
        readPackageFile('docs/release-notes-v0.4.8.md'),
        readPackageFile('docs/release-notes-v0.4.9.md'),
        readPackageFile('docs/release-notes-v0.4.10.md'),
        readPackageFile('docs/release-notes-v0.4.11.md'),
        readPackageFile('docs/release-notes-v0.4.12.md'),
        readPackageFile('docs/release-notes-v0.4.13.md'),
        readPackageFile('docs/release-notes-v0.4.14.md'),
        readPackageFile('docs/release-notes-v0.4.15.md'),
        readPackageFile('docs/release-notes-v0.4.16.md'),
        readPackageFile('docs/release-notes-v0.4.17.md'),
        readPackageFile('docs/release-notes-v0.4.18.md'),
        readPackageFile('docs/release-notes-v0.4.19.md'),
        readPackageFile('docs/release-notes-v0.4.20.md'),
        readPackageFile('docs/release-notes-v0.4.21.md'),
        readPackageFile('docs/release-notes-v0.4.22.md'),
        readPackageFile('docs/release-notes-v0.4.23.md')
    ])
    const pkg = JSON.parse(rawPackage)

    assert.equal(pkg.version, '0.4.23')
    assert.equal(pkg.files.includes('docs'), true)
    assert.match(readme, /docs\/release-notes-v0\.2\.0\.md/)
    assert.match(readme, /docs\/release-notes-v0\.3\.0\.md/)
    assert.match(readme, /docs\/release-notes-v0\.4\.0\.md/)
    assert.match(readme, /docs\/release-notes-v0\.4\.1\.md/)
    assert.match(readme, /docs\/release-notes-v0\.4\.2\.md/)
    assert.match(readme, /docs\/release-notes-v0\.4\.3\.md/)
    assert.match(readme, /docs\/release-notes-v0\.4\.4\.md/)
    assert.match(readme, /docs\/release-notes-v0\.4\.5\.md/)
    assert.match(readme, /docs\/release-notes-v0\.4\.6\.md/)
    assert.match(readme, /docs\/release-notes-v0\.4\.7\.md/)
    assert.match(readme, /docs\/release-notes-v0\.4\.8\.md/)
    assert.match(readme, /docs\/release-notes-v0\.4\.9\.md/)
    assert.match(readme, /docs\/release-notes-v0\.4\.10\.md/)
    assert.match(readme, /docs\/release-notes-v0\.4\.11\.md/)
    assert.match(readme, /docs\/release-notes-v0\.4\.12\.md/)
    assert.match(readme, /docs\/release-notes-v0\.4\.13\.md/)
    assert.match(readme, /docs\/release-notes-v0\.4\.14\.md/)
    assert.match(readme, /docs\/release-notes-v0\.4\.15\.md/)
    assert.match(readme, /docs\/release-notes-v0\.4\.16\.md/)
    assert.match(readme, /docs\/release-notes-v0\.4\.17\.md/)
    assert.match(readme, /docs\/release-notes-v0\.4\.18\.md/)
    assert.match(readme, /docs\/release-notes-v0\.4\.19\.md/)
    assert.match(readme, /docs\/release-notes-v0\.4\.20\.md/)
    assert.match(readme, /docs\/release-notes-v0\.4\.21\.md/)
    assert.match(readme, /docs\/release-notes-v0\.4\.22\.md/)
    assert.match(readme, /docs\/release-notes-v0\.4\.23\.md/)
    assert.match(v020, /^# gerber-toolkit 0\.2\.0/m)
    assert.match(v030, /^# gerber-toolkit 0\.3\.0/m)
    assert.match(v040, /^# gerber-toolkit 0\.4\.0/m)
    assert.match(v041, /^# gerber-toolkit 0\.4\.1/m)
    assert.match(v042, /^# gerber-toolkit 0\.4\.2/m)
    assert.match(v043, /^# gerber-toolkit 0\.4\.3/m)
    assert.match(v044, /^# gerber-toolkit 0\.4\.4/m)
    assert.match(v045, /^# gerber-toolkit 0\.4\.5/m)
    assert.match(v046, /^# gerber-toolkit 0\.4\.6/m)
    assert.match(v047, /^# gerber-toolkit 0\.4\.7/m)
    assert.match(v048, /^# gerber-toolkit 0\.4\.8/m)
    assert.match(v049, /^# gerber-toolkit 0\.4\.9/m)
    assert.match(v0410, /^# gerber-toolkit 0\.4\.10/m)
    assert.match(v0411, /^# gerber-toolkit 0\.4\.11/m)
    assert.match(v0412, /^# gerber-toolkit 0\.4\.12/m)
    assert.match(v0413, /^# gerber-toolkit 0\.4\.13/m)
    assert.match(v0414, /^# gerber-toolkit 0\.4\.14/m)
    assert.match(v0415, /^# gerber-toolkit 0\.4\.15/m)
    assert.match(v0416, /^# gerber-toolkit 0\.4\.16/m)
    assert.match(v0417, /^# gerber-toolkit 0\.4\.17/m)
    assert.match(v0418, /^# gerber-toolkit 0\.4\.18/m)
    assert.match(v0419, /^# gerber-toolkit 0\.4\.19/m)
    assert.match(v0420, /^# gerber-toolkit 0\.4\.20/m)
    assert.match(v0421, /^# gerber-toolkit 0\.4\.21/m)
    assert.match(v0422, /^# gerber-toolkit 0\.4\.22/m)
    assert.match(v0423, /^# gerber-toolkit 0\.4\.23/m)
})

test('common entrypoints expose shared APIs and extensions retain native APIs', async () => {
    const [rootApi, parser, project, renderers, scene3d, extensions] =
        await Promise.all([
            import('../src/index.mjs'),
            import('../src/parser.mjs'),
            import('../src/project.mjs'),
            import('../src/renderers.mjs'),
            import('../src/scene3d.mjs'),
            import('../src/extensions.mjs')
        ])

    assert.equal(parser.Parser, rootApi.Parser)
    assert.equal(project.ProjectLoader, rootApi.ProjectLoader)
    assert.equal(renderers.PcbSvgRenderer, rootApi.PcbSvgRenderer)
    assert.equal(scene3d.PcbScene3dBuilder, rootApi.PcbScene3dBuilder)
    assert.equal(typeof extensions.GerberParser, 'function')
    assert.equal(typeof extensions.GerberProjectLoader, 'function')
    assert.equal(typeof extensions.GerberPcbSvgRenderer, 'function')
    assert.equal(typeof extensions.PcbScene3dModelRegistry, 'function')
})

/**
 * The workflow publishes without anyone confirming it, so a release has to pass
 * the tests first, and nothing may be published from a branch.
 * npm compares the repository address with the repository of the workflow.
 */
test('releases reach npm only tested and only from a version tag', async () => {
    const pkg = JSON.parse(await readPackageFile('package.json'))
    const workflow = await readPackageFile('.github/workflows/publish.yml')
    const [testPart, publishPart] = workflow.split(/^ {4}publish:$/m)

    assert.equal(
        pkg.repository.url,
        'git+https://github.com/SunboX/gerber-toolkit.git'
    )
    assert.match(testPart, /^ {4}release:\n {8}types: \[published\]$/m)
    assert.match(testPart, /^ {4}cancel-in-progress: false\n {4}queue: max$/m)
    assert.match(testPart, /^ {14}run: npm test$/m)
    assert.doesNotMatch(testPart, /id-token/)
    assert.match(publishPart, /^ {8}needs: test$/m)
    assert.match(publishPart, /^ {8}if: github\.ref_type == 'tag'$/m)
    assert.match(publishPart, /^ {12}id-token: write$/m)
    assert.match(
        publishPart,
        /const expected = 'v' \+ pkg\.version.*process\.exit\(1\)/
    )
    assert.match(publishPart, /^ {18}fetch-depth: 0$/m)
    assert.match(
        publishPart,
        /!= "\$\(git tag --list 'v\*' --sort=-version:refname \| head -n 1\)" \]; then\n {22}OPTIONS=\(--tag older\)$/m
    )
    assert.match(
        publishPart,
        /^ {18}if ! npm publish "\$\{OPTIONS\[@\]\}"; then$/m
    )
    assert.doesNotMatch(workflow, /secrets\./)
})
