# Robust layer areas

## Problem

The canonical projection joins, cuts, and intersects the polygons of a layer.
Up to 0.4.5 it used `polygon-clipping`, which decides with floating point
numbers where edges meet. Edges that almost lie on each other can be ordered
differently at two places. The package then stops with "Unable to complete
output ring", "Unable to find segment in SweepLine tree", or "Infinite loop when
…", or it asks two rings in turn for their enclosing ring until the call stack is
full. One such area made `ProjectLoader` fail for the whole package. Browsers and
Node.js compute the last digits of sine and cosine differently, so a file could
fail in one and open in the other.

Every trace and pad was also cut at all mask openings of its side one after the
other, so the time grew with the product of both numbers.

## Considered approaches

1. Round the coordinates to a coarser grid before the package is called. This
   moves the places where it fails, but its crossings are still computed with
   rounding, so other artwork fails afterwards.
2. Repeat a failed operation with slightly changed input. The result depends on
   chance, and an endless recursion costs its full time before it is noticed.
3. Compute the areas on a fixed grid with decisions that do not depend on
   rounding. Edges on the grid either meet in a common point or keep clear of
   each other, so the border always closes. This is the selected approach.

## Design

`src/core/area/` holds the computation. It knows nothing about Gerber.

- Coordinates become whole numbers of 0.000001 mm. The parser rounds to the same
  step, so nothing that was drawn is lost.
- Every edge is split at its crossings and at every point it passes by less than
  half a step. The splitting points are rounded to the grid (snap rounding). A
  square around a grid point owns its lower and left side only, so every place
  belongs to exactly one point.
- Whether a point lies left of an edge and whether an edge passes a point is
  decided exactly: with floating point numbers where their error cannot matter,
  otherwise with whole numbers of any length.
- The split edges only meet in common points. A line sweeps over them from left
  to right and counts how often the subject and the clip cover each place. Edges
  with the wanted area on one side only are its border.
- Edges are sorted into cells, so that only near ones are compared. Dense places
  are divided further, and equal edges are split as one.

The projection uses this for the composition of dark and clear exposures, the
board outline, `FilePolarity` and `IPNEG`, mask openings, and aperture holes. The
board edge and the mask openings are sorted into boxes once, so that a trace or
pad only meets those near it. One that lies completely inside or outside keeps
its compact row.

Every layer has a report that catches failures. A failed area is left out, a
failed layer has no rows, and the bounds of all layers replace a failed board
area. Each becomes a diagnostic that names the file. It is a warning, because the
file was read and its native layer is complete; an error means that a file could
not be read.

## Acceptance criteria

- Invented artwork that stops 0.4.5 with each of the errors opens completely.
- The area computation returns what a plain computation with whole numbers of any
  length returns, for random edges of every size, repeated edges, edges that
  nearly lie on each other, and edges that all cross each other.
- Borders close and do not cross themselves. Every operation moves them by less
  than 0.000002 mm.
- Native layers and the drawings made from them do not change.
- When an area cannot be computed, the package opens with everything else, and a
  diagnostic names the file. This holds for a single area, a whole layer, the
  mask, and the outline.
- The number of rows of a layer is not limited by the call stack.
- `polygon-clipping` is not a dependency of the package.
