# gerber-toolkit 0.4.6

Version 0.4.6 computes the areas of a layer itself instead of through
`polygon-clipping`. Errors of that package made whole fabrication packages
unreadable. A failure that is left costs one area or one layer and is reported.
Packages that could be read before are drawn as before and open faster.

## Areas

- Areas are joined, cut, and intersected on a grid of 0.000001 mm, the rounding
  the parser uses. Edges are split where they cross or pass a point, and every
  such place moves to the grid. No decision depends on rounding.
- The errors "Unable to complete output ring", "Unable to find segment in
  SweepLine tree", "Infinite loop when …", and "Maximum call stack size
  exceeded" can no longer occur. Edges that almost lie on each other, curves of
  many short lines, outlines that run over themselves, and artwork drawn many
  times caused them. Which file failed depended on the last digits of floating
  point numbers, so it differed between browsers and Node.js.
- Every step moves a border by less than 0.000002 mm. Splinters without a visible
  size, which rounding left behind before, are gone, so a layer can have a few
  more or fewer rows.

## Failures

- An area that cannot be computed is left out. The layer is reported with
  `GERBER_AREA_NOT_COMPUTED` and the number of missing areas.
- A layer that cannot be computed as a whole has no rows and is reported with
  `GERBER_LAYER_NOT_COMPUTED`. The other layers open.
- When the area of the board outline cannot be computed, it is reported as a
  missing area, and the bounds of all layers take its place.
- `source` and the message name the file in each of these diagnostics. They are
  warnings, since the file was read and its native layer is complete. An error
  stays the sign of a file that could not be read.

## Speed

- The board edge and the mask openings are sorted into boxes once. A trace or pad
  is only cut at those near it instead of at all of them.
- Dark exposures and the clear ones after them are composed in one step.
- Outlines that cross themselves are resolved together.
- A layer is composed once, also when `FilePolarity` or `IPNEG` turns it.

## Compatibility

- Entrypoints, options, return shapes, and native layers are unchanged. The two
  diagnostic codes are new.
- `polygon-clipping` is no longer a dependency.

## Verification

- Tests with invented artwork cover each of the errors, the area computation
  against a plain computation with whole numbers of any length, packages with a
  failing area, layer, or outline, and layers with 140,000 rows.
- Release gates include the complete package suite, formatter check, feature
  preservation audit, benchmark contract, and npm package dry run.
