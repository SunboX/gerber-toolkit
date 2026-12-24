# API

## Root contract

`gerber-toolkit` exposes the same exact root names as the other ECAD toolkits:

```js
import {
    BomTableRenderer,
    CircuitJsonDocument,
    CircuitJsonDocumentContext,
    CircuitJsonIndexer,
    CircuitJsonUnits,
    ManufacturingService,
    Parser,
    PcbInteractionIndex,
    PcbScene3dBuilder,
    PcbScene3dPreparator,
    PcbSvgRenderer,
    ProjectLoader,
    QueryService,
    SchematicSvgRenderer,
    SelfAdjustingComputation,
    SimulationService,
    ToolkitCapabilities,
    ToolkitError
} from 'gerber-toolkit'
```

All source-neutral services operate on canonical CircuitJSON documents or
prepared `CircuitJsonDocumentContext` values and are the same implementations
exported by `circuitjson-toolkit`.

## Parser

```js
import { Parser } from 'gerber-toolkit/parser'
```

### `Parser.parse(input, options)`

Parses one Gerber or Excellon source synchronously. `input` is:

```js
{
    fileName: 'board.gtl',
    data: stringOrArrayBufferOrUint8Array,
    assets: []
}
```

It returns an immutable `ecad-toolkit.document.v1` envelope. The canonical
CircuitJSON array is `document.model`; source facts are in `document.source`,
and Gerber-only information is namespaced under `document.extensions.gerber`.

The convergence builder transfers its newly decoded ordinary CircuitJSON and
native extension graphs into the shared owned-document validator. Eligible
graph nodes retain identity and are deeply frozen in place, avoiding a second
full defensive copy. This is an internal ownership optimization after source
decoding: raw caller data remains untrusted, and every public parser parameter,
validation rule, document field, and return shape is unchanged.

### `Parser.parseAsync(input, options)`

Returns the same envelope asynchronously. Common options are:

- `worker`: `'auto'`, `true`, or `false`
- `signal`: `AbortSignal`
- `onProgress`: receives monotonic progress rows
- `extensions`: `'none'`, `'metadata'`, `'canonical'`, `'full'`, or selected ids
- `preserveRaw`: retains the full native model
- `decodeAssets`: `'none'`, `'metadata'`, or `'full'`
- `retainSource`: `'none'` or `'reference'`
- `transferInput`: permits worker transfer of owned input buffers
- `reports`: requested report ids; unavailable ids fail explicitly

`Parser.tryParse(input, options)` returns `{ ok: true, value }` or
`{ ok: false, error, diagnostics }`. `Parser.supports(input)` performs bounded
filename/content detection and never throws.

## Project loading

```js
import { ProjectLoader } from 'gerber-toolkit/project'
```

`ProjectLoader.load(entries, options)` and `loadAsync(entries, options)` accept
a dense array of descriptor-safe entries:

```js
;[
    { name: 'board-F_Cu.gtl', data: topCopperBytes },
    { name: 'board-PTH.drl', data: drillBytes },
    { name: 'model.step', data: modelBytes }
]
```

A `{ name: 'board.zip', data: zipBytes }` entry is expanded internally; callers
do not need a ZIP adapter. Its files take its place under
`<archive name without .zip>/<path in the archive>`. Supported fabrication
members become one canonical document, while non-fabrication companions and
attached assets are preserved according to `decodeAssets`. `archiveLimits`
configures common entry, expanded-byte, and compression-ratio ceilings.

- A layer that is damaged in its archive gives an `ERR_ARCHIVE_INVALID`
  diagnostic whose `source` names it, and the other layers open. A damaged
  companion gives a warning and keeps `data: null`.
- An archive that cannot be read is reported under its own name and stays a
  companion while the other entries open. When nothing opens, the load fails
  with the code of that reason and lists every reason in
  `details.diagnostics`.
- An archive inside an archive stays a closed companion. An archive that holds
  nothing but further archives fails with `ERR_ARCHIVE_LIMIT_EXCEEDED` and
  `details.limit` `maxArchiveDepth`.
- Where the unpacked copy of an archive lies beside it, the unpacked file is
  used. Hidden files and folders and `__MACOSX` are left out.

- A layer with an area that cannot be computed gives a
  `GERBER_AREA_NOT_COMPUTED` or `GERBER_LAYER_NOT_COMPUTED` diagnostic, and
  everything else opens. The [model format](model-format.md) describes both.

Files without a known suffix are fabrication files when they start with a
Gerber or Excellon command and hold a whole one within their first 2048
characters. `supports()` unpacks no more than that start.

`ProjectLoader.tryLoad()` returns a discriminated result and
`ProjectLoader.supports()` returns a non-throwing boolean.

### Progress within a package

With `documentProgress: true`, `loadAsync()` also tells how far it is inside of a
file and of the board that all files form, so a progress bar keeps moving while a
single large layer is read:

```js
await ProjectLoader.loadAsync(entries, {
    documentProgress: true,
    onProgress: ({ detail, document, work }) => {
        if (work) show(detail, document?.phase, work.completed / work.total)
    }
})
```

First every file is read. `detail` names it, and `document.phase` is `decode`. Then
all of them become one board, which `detail` names from there on. Its CircuitJSON
elements are made in the phase `adapt`, and its document is put together, checked,
and frozen in the phase `validate`.

`work` holds the work of the whole package in the milliseconds that it usually
takes. A file counts by its size, one of an archive by its unpacked size. The fields
are the same for all source formats, see
[Progress of a load](https://github.com/SunboX/circuitjson-toolkit/blob/main/docs/progress.md).

## Package layout

| Subpath                                    | Purpose                                                                 |
| ------------------------------------------ | ----------------------------------------------------------------------- |
| `gerber-toolkit/parser`                    | Parser envelope, worker protocol, progress, assets, diagnostics, errors |
| `gerber-toolkit/project`                   | Project loader, archive paths and limits, project envelope              |
| `gerber-toolkit/renderers`                 | Shared CircuitJSON SVG and BOM renderers                                |
| `gerber-toolkit/interaction`               | Shared PCB interaction index                                            |
| `gerber-toolkit/query`                     | Shared document query service                                           |
| `gerber-toolkit/manufacturing`             | Shared manufacturing exporters                                          |
| `gerber-toolkit/simulation`                | Shared injected simulation service                                      |
| `gerber-toolkit/scene3d`                   | Shared CircuitJSON scene builder and preparator                         |
| `gerber-toolkit/capabilities`              | Machine-readable capability inventory                                   |
| `gerber-toolkit/extensions`                | Complete native 0.1.21 API plus shared extension helpers                |
| `gerber-toolkit/testing`                   | Shared contract fixtures and conformance helpers                        |
| `gerber-toolkit/workers/parser.worker.mjs` | Common parser worker protocol endpoint                                  |
| `gerber-toolkit/styles/renderers.css`      | Optional renderer styles                                                |

## Typed failures

Parser and project failures use `ToolkitError` with stable `code`, `category`,
`format`, `source`, and `details` fields. Cancellation is
`ERR_CANCELLED`; unsupported inputs and capabilities fail explicitly rather
than returning partial placeholder results.
