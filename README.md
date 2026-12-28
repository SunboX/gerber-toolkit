# gerber-toolkit

[![AI-assisted PRs welcome](https://img.shields.io/badge/AI--assisted_PRs-welcome-brightgreen)](https://github.com/SunboX/gerber-toolkit/blob/main/AI_POLICY.md)

Browser-safe Gerber and Excellon parsing into immutable CircuitJSON document
envelopes, plus the shared ECAD rendering, interaction, query, manufacturing,
simulation, and 3D scene APIs.

## Breaking API convergence

Version 0.2.0 intentionally changes root names, parameters, return shapes, and
package subpaths. The root now exposes the same 18-class API as
`circuitjson-toolkit`, `altium-toolkit`, and `kicad-toolkit`. `Parser.parse()`
returns an `ecad-toolkit.document.v1` envelope whose `model` is CircuitJSON,
and `ProjectLoader.load()` returns an `ecad-toolkit.project.v1` envelope.

Version 0.3.0 updates the shared runtime baseline to CircuitJSON Toolkit 1.2
and makes performance release gates hardware-aware. Comparable environments
retain their absolute and relative timing thresholds, while different hardware
still has to pass the deterministic structural and size gates. See the
[0.3.0 release notes](docs/release-notes-v0.3.0.md).

Version 0.4.0 adopts newly decoded CircuitJSON and native extension graphs at
the shared validation boundary. Their ordinary nodes retain identity and are
deeply frozen without a redundant defensive graph copy. Parser parameters,
document envelopes, extension fields, and return shapes remain unchanged. See
the [0.4.0 release notes](docs/release-notes-v0.4.0.md).

Version 0.4.1 keeps unordered endpoint reconstruction for discovering board
profiles, but requires inferred dark cutouts on ambiguous mechanical layers to
follow a directed, source-order-continuous closed path. Gerber regions,
clear-polarity contours, and authoritative X2 `FileFunction=Profile` layers
retain their explicit cutout semantics. Closure checks now use normalized
segment endpoints, and sampled arcs are normalized once as they enter profile
projection instead of repeatedly normalizing growing paths. Public APIs and
return shapes remain unchanged. See the
[0.4.1 release notes](docs/release-notes-v0.4.1.md).

Version 0.4.2 supersedes 0.4.1 with parser-owned draw-run provenance and a
material-aware containment tree. D02 moves, flashes, polarity transitions,
regions, and step-repeat instances can no longer be collapsed into one inferred
cutout path. Ineligible artwork remains transparent to nested material parity,
while X2 profiles, Gerber regions, clear geometry, fragmented outer profiles,
and disjoint boards retain their established behavior. Chunked chaining and an
indexed contour-boundary test also remove the quadratic growth and large-array
overflow paths found during release review. Canonical envelopes and service
return shapes are unchanged; native line and arc primitives add
`sourcePathId`. See the
[0.4.2 release notes](docs/release-notes-v0.4.2.md).

Version 0.4.3 gives generated Gerber 3D scenes source-neutral via masking.
Plated via annuli use the authored copper flash diameter and are tented on each
mask-bearing surface by default. A surface stays open only when the via lies
inside a larger copper pad that is opened by that side's solder-mask artwork,
including offset and rotated via-in-pad geometry. See the
[0.4.3 release notes](docs/release-notes-v0.4.3.md).

Version 0.4.4 scales large copper-image unions by separating spatially
independent polygon components before bounded composition, while falling back
to the conservative union path when separation cannot be proven cheaply. It
also prevents via-owned flashes from being exposed as host-pad mask openings
and re-exports the shared self-adjusting computation runtime. See the
[0.4.4 release notes](docs/release-notes-v0.4.4.md).

Version 0.4.5 reads the files of a ZIP archive one by one, so that a damaged
file is named and costs no other layer, and recognizes fabrication files
without a known suffix by whole commands instead of single letters. See the
[0.4.5 release notes](docs/release-notes-v0.4.5.md).

Version 0.4.6 computes the areas of a layer on a fixed grid with exact
decisions. Artwork whose edges almost lie on each other no longer makes a whole
package unreadable, and a failure that is left costs one area or one layer and
is reported. Large packages open several times faster. See the
[0.4.6 release notes](docs/release-notes-v0.4.6.md).

Version 0.4.7 gives strokes and oval pads their round ends in every computed
area. Up to 0.4.6 the ends were cut into the stroke instead of added to it, so
copper, legend, and mask openings came out too short. See the
[0.4.7 release notes](docs/release-notes-v0.4.7.md).

Version 0.4.8 computes the areas of a layer in less than half of the time, with
the same results. See the [0.4.8 release notes](docs/release-notes-v0.4.8.md).

Version 0.4.9 takes the role and the side of a layer from the X2 file function
that a file states about itself. Boards are drawn even when the names of their
files tell nothing about the layers, and paste files such as `board-F_Paste.gbr`
belong to their side. Large boards are drawn many times faster. See the
[0.4.9 release notes](docs/release-notes-v0.4.9.md).

Version 0.4.10 makes shapes translucent through their colors instead of `opacity`,
so browsers paint drawings of boards many times faster. See the
[0.4.10 release notes](docs/release-notes-v0.4.10.md).

Version 0.4.11 draws circles and half circles right, gives round boards their
surface, draws slots as wide as their tool, and reads drill files in the Gerber
format. Clicks leave out what a viewer hides. See the
[0.4.11 release notes](docs/release-notes-v0.4.11.md).

Version 0.4.12 tells how far a package is loaded, also while a single large layer is
read. See the [0.4.12 release notes](docs/release-notes-v0.4.12.md).

Version 0.4.13 draws every part of a macro pad in the color of its pad. Pads with an
outline are no longer pale on the other side of a board. See the
[0.4.13 release notes](docs/release-notes-v0.4.13.md).

Version 0.4.14 shows bare copper wherever the solder-mask file is open, also over
pads made of macros and over holes, draws pads of any form in 3D, and reads milled
arcs and the plating of every tool from Excellon files. See the
[0.4.14 release notes](docs/release-notes-v0.4.14.md).

Version 0.4.15 draws every pad as the one shape that its file states: rounded pads
without blotches, thermal pads, target marks, and pads with holes. Pads and blocks are
mirrored, turned, and scaled at their place. See the
[0.4.15 release notes](docs/release-notes-v0.4.15.md).

Version 0.4.16 lets clicks hit pads, holes, and areas only where they are drawn, not in
the whole rectangle around them. See the
[0.4.16 release notes](docs/release-notes-v0.4.16.md).

Version 0.4.17 cuts clear shapes of every kind out of the copper and the silkscreen of 3D
scenes and draws the flashes of the silkscreen. See the
[0.4.17 release notes](docs/release-notes-v0.4.17.md).

Version 0.4.18 makes 3D scenes of boards with many pads smaller and builds them faster.
See the [0.4.18 release notes](docs/release-notes-v0.4.18.md).

Version 0.4.19 keeps the silkscreen of 3D scenes whole over pads and vias below solder mask.
See the [0.4.19 release notes](docs/release-notes-v0.4.19.md).

Version 0.4.20 reads the rare commands of Excellon files: rows of holes, moved zero points,
relative places, milled circles, and repeated patterns. Metric files whose numbers leave out the
decimal point have their holes at the right places. See the
[0.4.20 release notes](docs/release-notes-v0.4.20.md).

Version 0.4.21 keeps the copper around the holes of pads that a file draws with a round pen in 3D
scenes. See the [0.4.21 release notes](docs/release-notes-v0.4.21.md).

Version 0.4.22 lets CircuitJSON rows tell whether copper is a pad, a track, a via, or an area, so that
viewers can hide the same objects everywhere. See the
[0.4.22 release notes](docs/release-notes-v0.4.22.md).

Version 0.4.23 finds the edge of a board in 3D scenes and drawings in whatever order and direction a
file draws its strokes. Exported boards keep their round corners. See the
[0.4.23 release notes](docs/release-notes-v0.4.23.md).

No Gerber functionality was removed. The complete 0.1.21 parser, renderer,
interaction, and native 3D APIs remain available from
`gerber-toolkit/extensions`. See the [migration guide](docs/migration.md).

## Features

- Parses RS-274X Gerber and Excellon sources in browsers and Node.js.
- Projects representable board, copper, solder-mask, paste, legend,
  documentation, and drill geometry into CircuitJSON. X2 `TO.C`, `TO.P`, and
  `TO.N` attributes become components, ports, and connectivity only when those
  source attributes establish the ownership explicitly.
- Preserves disjoint board outlines and cutouts, ordered dark/clear image
  composition, X2 `FilePolarity`, legacy `IPNEG`, aperture holes, macro/block
  transforms, plated/non-plated hits, and routed slots and arcs.
- Reads drill files in the Excellon and in the Gerber format.
- Loads `{ name, data }` entry arrays and expands ZIP entries internally with
  bounded entry, byte, compression-ratio, and path checks. A damaged file or an
  unreadable archive is reported and does not cost the other layers.
- Uses one common parser/project contract with progress, cancellation, workers,
  assets, source retention, typed errors, and discriminated `try*` results.
- Uses the shared CircuitJSON context, SVG/BOM renderers, interaction indexes,
  queries, manufacturing exports, injected simulation, and 3D scene services.
- Re-exports the canonical `SelfAdjustingComputation` runtime for persistent
  consumers with explicit mutable input boundaries.
- Retains exact native fabrication geometry on request through the Gerber
  extension namespace.
- Uses bounded polygon composition only for artwork that needs it; ordinary
  traces and pads retain their compact canonical rows and stable identities.
- Draws strokes and oval pads with round ends in every computed area, as the
  native renderer does.
- Draws pads made of macros, pads with holes, and blocks as the format defines them.
  Drawings, exports, and bounds use the same shapes.
- Computes areas on a fixed grid with exact decisions. An area or layer that
  cannot be computed is reported and does not cost the others.
- Computes a macro once for all of its flashes, and equal layers of an archive
  once for all of them.
- Runs locally; parsing does not send source data over the network.

## Install

```bash
npm install gerber-toolkit
```

## Usage

```js
import {
    CircuitJsonDocumentContext,
    Parser,
    PcbInteractionIndex,
    PcbScene3dBuilder,
    PcbSvgRenderer,
    QueryService
} from 'gerber-toolkit'

const document = await Parser.parseAsync(
    { fileName: file.name, data: await file.arrayBuffer() },
    { worker: 'auto' }
)
const context = CircuitJsonDocumentContext.prepare(document, {
    indexes: ['elements', 'relations', 'connectivity', 'spatial']
})

const svg = PcbSvgRenderer.render(context)
const hits = PcbInteractionIndex.create(context).hitTest({ x: 10, y: 5 })
const components = QueryService.create(context).query({
    select: 'components'
})
const scene = PcbScene3dBuilder.build(context)

console.log(document.model, svg, hits, components.items, scene)
```

Load several fabrication files, or one ZIP blob, without an app adapter:

```js
import { ProjectLoader } from 'gerber-toolkit/project'

const project = await ProjectLoader.loadAsync([
    { name: 'board.zip', data: zipArrayBuffer }
])

console.log(project.documents[0].model)
```

Optional renderer CSS is available through:

```js
import 'gerber-toolkit/styles/renderers.css'
```

Use the exact native API deliberately when it is required:

```js
import {
    GerberParser,
    GerberPcbSvgRenderer,
    PcbScene3dBuilder
} from 'gerber-toolkit/extensions'

const nativeDocument = GerberParser.parseArrayBuffer(file.name, arrayBuffer)
const nativeSvg = GerberPcbSvgRenderer.render(nativeDocument)
const nativeScene = PcbScene3dBuilder.build(nativeDocument)
```

## Documentation

- [API](docs/api.md)
- [Capabilities](docs/capabilities.md)
- [Migration from 0.1.21](docs/migration.md)
- [0.4.23 release notes](docs/release-notes-v0.4.23.md)
- [0.4.22 release notes](docs/release-notes-v0.4.22.md)
- [0.4.21 release notes](docs/release-notes-v0.4.21.md)
- [0.4.20 release notes](docs/release-notes-v0.4.20.md)
- [0.4.19 release notes](docs/release-notes-v0.4.19.md)
- [0.4.18 release notes](docs/release-notes-v0.4.18.md)
- [0.4.17 release notes](docs/release-notes-v0.4.17.md)
- [0.4.16 release notes](docs/release-notes-v0.4.16.md)
- [0.4.15 release notes](docs/release-notes-v0.4.15.md)
- [0.4.14 release notes](docs/release-notes-v0.4.14.md)
- [0.4.13 release notes](docs/release-notes-v0.4.13.md)
- [0.4.12 release notes](docs/release-notes-v0.4.12.md)
- [0.4.11 release notes](docs/release-notes-v0.4.11.md)
- [0.4.10 release notes](docs/release-notes-v0.4.10.md)
- [0.4.9 release notes](docs/release-notes-v0.4.9.md)
- [0.4.8 release notes](docs/release-notes-v0.4.8.md)
- [0.4.7 release notes](docs/release-notes-v0.4.7.md)
- [0.4.6 release notes](docs/release-notes-v0.4.6.md)
- [0.4.5 release notes](docs/release-notes-v0.4.5.md)
- [0.4.4 release notes](docs/release-notes-v0.4.4.md)
- [0.4.3 release notes](docs/release-notes-v0.4.3.md)
- [0.4.2 release notes](docs/release-notes-v0.4.2.md)
- [0.4.1 release notes](docs/release-notes-v0.4.1.md)
- [0.4.0 release notes](docs/release-notes-v0.4.0.md)
- [0.3.0 release notes](docs/release-notes-v0.3.0.md)
- [0.2.0 release notes](docs/release-notes-v0.2.0.md)
- [Model format](docs/model-format.md)
- [Testing and performance](docs/testing.md)
- [Library scope](spec/library-scope.md)
- [Robust layer areas](spec/robust-layer-areas.md)
- [Round stroke ends](spec/round-stroke-ends.md)
- [Faster layer areas](spec/faster-layer-areas.md)
- [Clear shapes in scenes](spec/clear-shapes-in-scenes.md)
- [Holes in drawn copper](spec/holes-in-drawn-copper.md)

## Development

```bash
npm install
npm test
npm run check:features -- --strict
npm run benchmark
npm run check:format
```

## License

The software is available under GPL-3.0-or-later or a separate commercial
license. Documentation and non-code text are licensed under CC-BY-SA-4.0 unless
otherwise marked. See [LICENSE](LICENSE),
[COMMERCIAL-LICENSE.md](COMMERCIAL-LICENSE.md), and [NOTICE.md](NOTICE.md).
