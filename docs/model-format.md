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
- `source_type` on copper rows whose type alone tells something else: `pad` and
  `track` on a `pcb_copper_pour`, which pads of an unusual shape and copper that
  the solder mask covers in part become, and `via` on the `pcb_smtpad` or
  `pcb_copper_pour` of a small round flash with a small drill in its middle
- `source_layer` on neutral rows of the solder mask and the solder paste, such as
  `F.Mask` or `B.Paste`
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

A pad made of a macro and an aperture with a hole are one image. Every part of a macro
turns around the origin of the macro. A cleared part only erases earlier parts of the
same macro, and a hole shows what lies below the pad. The shapes of a flashed block join
those of the layer, so a clear one also erases what lies below the block.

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

A native 3D scene has the edge of the board in `board.segments`, as lines and arcs that follow each
other, and its cutouts in `board.cutouts`. Arcs state their ends, their center, and with `startAngle`
and `sweepAngle` the way between them in degrees. Without segments, the board fills its `widthMil` and
`heightMil`.

- A file may draw the edge as strokes in any order and direction. Strokes that are drawn twice or lead
  nowhere change nothing. Where several strokes meet, the edge follows the outermost ones.
- Closed contours that a file draws in one go cut the board. Loops of loose strokes cut it only when
  their file states that it is the profile, since they can be drawings otherwise.
- A contour that takes half of the board or more is a line along its edge. It only cuts a window when
  its file states the profile and hardly any copper, hole, or drawing lies inside of it.
- A gap in the edge is closed with a straight line when the open strokes reach all four corners.
- A contour with gaps around it does not become the board when hardly any copper, hole, or drawing
  lies inside of it. It is a cutout then.
- Loose strokes around several boards make one body below all of them.

Native 3D scenes hand every hole to one copper flash, also when the drill file rounds
its place, up to a thousandth of an inch. The via `diameter` is the authored copper
annulus diameter when one is available, with a physical barrel-wall fallback for
drill-only holes.

The solder-mask file of a side decides which copper is bare there, by the exact shapes
of its openings:

- A pad is bare when openings leave more than half of it free. Pads state this as
  `hasTopSolderMaskOpening` and `hasBottomSolderMaskOpening`.
- A via is covered (`isTentingTop`, `isTentingBottom`) unless the mask is open over its
  hole.
- A track, an arc, or an area states `solderMaskOpening` when it lies in openings as a
  whole.
- All copper of a side without a mask file is bare.

Pads that are neither circles nor rectangles have their copper in `outlineRegions`, in
mils around their `x` and `y`. Equal pads share one outline, so copy it before you change
it. The hole of a pad may lie beside its `x` and `y` (`holeOffsetX`, `holeOffsetY`). This
offset and `holeRotation` count in the axes of the board.

A clear shape of a file cuts everything that comes before it in its layer:

- A cut pad has the rest of its copper in `outlineRegions`.
- What is left of a track, an arc, or an area of copper is one row of `polygons` for every
  piece, with `points` and `holes`.
- On the silkscreen, pieces are in `fills`. Those of a line or an arc state
  `isStroke: true`, so that a viewer can draw them as wide as whole ones.

A hole takes copper away from the strokes that it meets:

- A track that runs into a pad ends flat in front of the hole (`capStartRound`, `capEndRound`),
  because the pad is the copper around it.
- A track or an arc that is itself the copper around a hole stays whole and names the hole in
  `holes`, a list of closed rings like those of `polygons`. Pads that a file draws with a round pen
  are such strokes. So are arcs and dots that would cover a hole. A viewer has to cut these holes
  out. All strokes at one hole share its ring, so copy it before you change it.
- A track that is narrower than a round hole without copper around it keeps half of its width away
  from the hole.
- Rows of `polygons` that clear shapes have left of a stroke are without the holes already.

The wall of a plated hole is copper, too:

- Every plated round hole has a barrel among the `vias` (`barrelOnly: true`).
- A plated slot that lies in strokes or areas has a pad without sizes. This pad states
  `barrelOnly: true`.
- The pad of any other slot tells by its sizes that there is copper around the slot.

Round and oval flashes of the silkscreen are `tracks`, a dot is one without a length. Other
flashes are `fills`.

The pads and holes in `drillCutouts` are those that the silkscreen of the side comes near.
All others would cut nothing. Silkscreen is printed on the solder mask, so a covered pad or via
only cuts it with its hole.

An app that prepares scenes in a worker has to copy the document there. Give the worker
`PcbScene3dScenePreparator.sceneDocument(native)` instead of the whole native document. It
makes the same scene, but its layers of inner copper, paste, and drawings have no shapes.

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
extension decide. Excellon files are recognized by their name and content. A layer whose
file states one of the functions of the table has `isRoleStated: true`.

### Flashes

| `shape`                                | Further fields                                   |
| -------------------------------------- | ------------------------------------------------ |
| `circle`, `polygon`, `rect`, `obround` | their size, and `hole` for an open middle        |
| `macro`                                | `primitives` around the origin of the macro      |
| `block`                                | `primitives` that have been moved to their place |

- `transform` has `mirror`, `rotation`, and `scale`. They act in the order mirror, scale,
  rotation around `x` and `y`. Sizes of standard apertures are scaled already.
- All flashes of an aperture made of a macro share their `primitives`, so copy them before
  you change them.
- A flashed block with clear shapes becomes several flashes, one for every run of dark or
  clear shapes. With clear polarity, dark and clear are exchanged.
- The `transform` and the polarity of a block act on all of its `primitives`, which do not
  contain them yet.

### Drill layers

The holes of a layer are in `drills`, whether its file is written in the Excellon
or in the Gerber format. The content decides about the format, not the name.

| Hole       | Fields                                                       |
| ---------- | ------------------------------------------------------------ |
| Round hole | `x`, `y`, `diameter`, `plated`                               |
| Slot       | `type: 'slot'`, `x1`, `y1`, `x2`, `y2`, `diameter`, `plated` |

- Holes of Excellon files also name their `tool`. Gerber files do not name one.
- Numbers of Excellon files can leave out the decimal point. Their digits stand in a comment
  (`;FILE_FORMAT=4:4`, or `; FORMAT={3:3/` as KiCad writes it), else behind the unit
  (`METRIC,TZ,000.000`). Without either they are 3:3 in millimeters and 2:4 in inches.
- Excellon files mill ways with `G01`, `G02`, and `G03`. A straight way is a slot, and an
  arc is a row of slots.
- Rows (`R`), relative places (`G91`), moved zero points (`G93`), and repeated patterns (`M25`,
  `M01`, `M02`) of Excellon files are resolved, so every hole is in `drills` at its own place.
- Circles that a tool mills (`G32`, `G33`) or drills (`G84`) are round holes of the stated size.
- Only the machine knows the holes of texts (`M97`, `M98`), stored patterns (`M99`, `P`), and
  groups (`G39`, `G82`, `G83`). They are missing, and `diagnostics` names each such command once.
- After repeats, a file has a million holes at most. `diagnostics` tells when some are missing.
- `plated` follows the last comment before the definition of a tool, such as
  `;TYPE=NON_PLATED` or `; #@! TA.AperFunction,Plated,PTH,ComponentDrill`. Without one,
  the file function or the name of the file decides.
- In a Gerber file, a flashed circle is a round hole. A line and an oval flash are
  slots, and an arc is a row of slots.
- Other shapes of such a file stay in `primitives`: rectangles, rings, macros,
  regions, and clear shapes.
