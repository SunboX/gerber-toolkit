# Model Format

The common parser returns an immutable document envelope:

```js
{
    schema: 'ecad-toolkit.document.v1',
    model: [
        {
            type: 'pcb_board',
            pcb_board_id: 'gerber_board_0',
            center: { x: 5, y: 4 },
            width: 10,
            height: 8,
            num_layers: 2
        }
    ],
    source: {
        format: 'gerber',
        fileName: 'board.gtl',
        fileType: 'gtl'
    },
    extensions: { gerber: {} },
    assets: [],
    diagnostics: [],
    statistics: {}
}
```

`model` is CircuitJSON and is the only representation consumed by the common
rendering, interaction, query, manufacturing, simulation, and scene services.
Gerber coordinates are normalized to millimeters.

The projection emits only semantics established by fabrication geometry or
explicit X2 attributes:

- one `pcb_board` per disjoint closed profile; regions, source-continuous dark
  contours, authoritative X2 profiles, and clear contours can become
  board-owned `pcb_cutout` rows, while non-physical mechanical artwork remains
  transparent to nested material parity; aggregate bounds are a documented
  fallback when no closed profile exists
- `pcb_trace`, `pcb_smtpad`, and `pcb_copper_pour` for copper strokes, flashes,
  regions, standard aperture holes, polygons, macros, and aperture blocks
- ordered BREP composition when clear exposures, file/image polarity, partial
  solder-mask coverage, or complex apertures cannot remain simple rows
- `pcb_silkscreen_*` for X2 Legend artwork, `pcb_solder_paste` for directly
  representable paste flashes, and neutral `pcb_note_*` rows for unsupported or
  ambiguous nonconductive artwork
- `pcb_hole` and `pcb_plated_hole` for non-plated/plated round hits and straight
  routed slots, including pill rotation and outer dimensions, from drill files in
  the Excellon and in the Gerber format
- `source_component`/`pcb_component`, `source_port`/`pcb_port`,
  `source_net`/`pcb_net`, and `source_trace` only when X2 `TO.C`, `TO.P`, and
  `TO.N` establish those facts

X2 ownership is indexed document-wide, so repeated pad flashes share the same
refdes/pin identity and cross-layer component facts deduplicate. `TO.P` owns a
pad when it conflicts with `TO.C`, and the document reports a diagnostic.
Missing net attributes remain unknown, explicit empty net attributes remain
unconnected, and multi-name `TO.N` connectivity is never collapsed to one
arbitrary name.

Gerber image generation is composed before physical interpretation. X2
`FilePolarity` is interpreted once inside the finite union of board profiles
minus cutouts; deprecated `IPNEG` reverses image generation first. Solder-mask
files become physical opening images, and partially intersected copper is split
into covered and exposed BREP rows. If polarity needs a domain but no profile is
available, aggregate fabrication bounds are used with an explicit diagnostic.

Strokes and oval pads have round ends in composed areas and mask openings. A
stroke covers every place its round pen reaches, also beyond the center of an arc,
and a stroke without a length is a dot. A half circle has 16 sides, and a side of
an arc spans five degrees at most. Lines of an aperture macro keep their square
ends.

Composed borders lie on a grid of 0.000001 mm, and every step of the computation
moves them by less than 0.000002 mm. An area that cannot be computed is missing
from `model` and reported in `diagnostics`:

| Code                        | Meaning                                                                                                                                                |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `GERBER_AREA_NOT_COMPUTED`  | Single areas of a layer are missing, `details.missingAreaCount` is their number. For the area of the board, the bounds of all layers are used instead. |
| `GERBER_LAYER_NOT_COMPUTED` | All areas of a layer are missing.                                                                                                                      |

Both are warnings: the file was read, and its native layer is complete. `source`
and the message name the file, and the message ends with the reason.

The adapter does not infer components, nets, pins, schematics, or assembly
models when the source omits the corresponding facts. Native details that have
no lossless CircuitJSON representation remain available in the Gerber
extension.

## Native extension

The default `extensions: 'canonical'` stores compact fabrication summary
metadata. The exact prior native document is included when callers select
`extensions: 'full'`, `preserveRaw: true`, or
`extensions: ['gerber.native-model']`:

```js
const document = Parser.parse(input, { extensions: 'full' })
const native = document.extensions.gerber.native
```

Native layers retain original roles, immutable file attributes,
definition-bound aperture attributes, object attributes, aperture-expanded
primitives, drills, slots, `FilePolarity`/`IPNEG`, transforms, exact arc-aware
bounds, and diagnostics. Parsed line and arc primitives also expose a stable
`sourcePathId`; pen-up, flash, polarity, and region boundaries end a path, and
step-repeat instances receive distinct identities. This keeps CAM inspection
and exact draw-run intent available without making native layout a hidden
dependency of common consumers.

Native 3D scenes classify plated drill barrels after copper flashes have been
matched. The via `diameter` is the authored copper annulus diameter when one is
available, with a physical barrel-wall fallback for drill-only holes.
`isTentingTop` and `isTentingBottom` are side-specific: a side with solder-mask
artwork is tented by default and is opened only when the via center lies inside
a larger, same-side copper pad whose mask aperture opens that pad. Containment
is evaluated in pad-local coordinates, so rotated and offset via-in-pad
geometry retains its authored surface opening.

## Project envelope

`ProjectLoader` returns `ecad-toolkit.project.v1`. Its `documents` contain the
same document envelopes, and `assets` contains decoded or metadata-only attached
and companion files. Archive member paths are normalized before extraction.

## Native layers

Every native layer has a `role` and a `side`. Both follow the X2 file function
where a file states one, as an attribute (`%TF.FileFunction,Paste,Top*%`) or as a
comment (`G04 #@! TF.FileFunction,Paste,Top*`):

| File function    | `role`                                | `side`            |
| ---------------- | ------------------------------------- | ----------------- |
| `Copper,Ln,Top`  | `top-copper`                          | `top`             |
| `Copper,Ln,Bot`  | `bottom-copper`                       | `bottom`          |
| `Copper,Ln,Inr`  | `fabrication-layer`                   | `both`            |
| `Soldermask,Top` | `top-soldermask`, `bottom-soldermask` | `top` or `bottom` |
| `Paste,Top`      | `top-paste`, `bottom-paste`           | `top` or `bottom` |
| `Legend,Top`     | `top-silkscreen`, `bottom-silkscreen` | `top` or `bottom` |
| `Profile`        | `board-outline`                       | `both`            |
| `Plated,…`       | `plated-drill`                        | `both`            |
| `NonPlated,…`    | `nonplated-drill`                     | `both`            |
| `Drillmap`       | `drill-map`                           | `both`            |

Other functions, such as `Glue,Top` or `AssemblyDrawing,Bot`, only tell the side
of a `fabrication-layer`. Without a file function, the file name and its
extension decide. Excellon files are recognized by their name and content.

### Drill layers

The holes of a layer are in `drills`, whether its file is written in the Excellon
or in the Gerber format. The content decides about the format, not the name.

| Hole       | Fields                                                       |
| ---------- | ------------------------------------------------------------ |
| Round hole | `x`, `y`, `diameter`, `plated`                               |
| Slot       | `type: 'slot'`, `x1`, `y1`, `x2`, `y2`, `diameter`, `plated` |

- Holes of Excellon files also name their `tool`. Gerber files do not name one.
- In a Gerber file, a flashed circle is a round hole. A line and an oval flash are
  slots, and an arc is a row of slots.
- Other shapes of such a file stay in `primitives`: rectangles, rings, macros,
  regions, and clear shapes.
