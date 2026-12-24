# gerber-toolkit 0.4.10

Version 0.4.10 lets browsers paint boards with less work. Shapes in a drawing are
translucent through their colors now, and no longer through `opacity`.

## Why it matters

A browser paints an element whose `opacity` is below 1 on a surface of its own
and puts this surface onto the picture afterwards. A board has thousands of such
elements. For a sample drawing of 5,000 elements this took 102 ms of the graphics
process for every new picture, and takes 6 ms now.

## Rules

- `fill-opacity` and `stroke-opacity` replace `opacity` on lines, arcs, flashes,
  and regions. The factors are the same as before.
- The parts of a macro inherit the values of their flash. Its lines lie above its
  areas, so they are a little more translucent. Together they look like the flash
  did before.
- A host that fades shapes with a rule for `opacity` still can. A rule for the two
  new properties is many times faster.

## Compatibility

- Entrypoints, options, return shapes, and the elements of a drawing are
  unchanged. Only the style sheet inside of the drawing differs.
- Where lines of one layer cross, the crossing looks as it did before.

## Verification

- Tests read the style sheet of a drawing: no rule sets `opacity`, and no rule
  makes the parts of a macro translucent twice.
- Pictures of a sample board and of its single files were compared with 0.4.9.
- Release gates include the complete package suite, formatter check, feature
  preservation audit, benchmark contract, and npm package dry run.
