# Faster layer areas

## Problem

Since 0.4.6 the areas of a layer are computed on a fixed grid. That made them
reliable, but for large packages it was the longest part of opening them. The
time went into three things:

- Work that was done more than once. Every flash of an aperture macro computed
  the macro again, archives that hold the same fabrication data twice computed
  every layer twice, and after each clear exposure all edges were compared again.
- Decisions that were made more often than needed. Edges of neighboring strokes
  share corners, and most pairs in a cell cannot meet at all. Their positions
  were still worked out for every end and once more for the crossing. Points and
  edges were sorted by comparing pairs, although they were found nearly in order.
- Memory. Every computation, also that of a macro with four edges, created its
  lists anew, and every corner of a stroke was an object. Cleaning up took a
  fifth of the time.

## Considered approaches

1. A coarser grid, or fewer corners per circle. This changes every result.
2. Leaving out edges inside of dark areas before edges are split. It helps
   layers of overlapping strokes only, and nine of ten packages have few of them.
   Edges can also be rounded in another order then, so results would differ by a
   grid step.
3. The same decisions with less work. The split edges and the border depend only
   on the drawn edges, not on the order in which they are compared, so everything
   that leaves the set of splitting points alone keeps the result. This is the
   selected approach.

## Design

- **Cells.** Every edge is located once per division, and the lists of all cells
  lie in one table. The edges of a cell are copied into one list, so that
  comparing them reads neighboring memory.
- **Pairs.** Two edges with a common corner are done when they leave it in
  clearly different directions. Otherwise the side of every end is computed once
  and used for touching and crossing. A pair with one edge clearly beside the
  other one is done as well.
- **Settled edges.** When nothing had to be split, the border of that area is
  made of edges that only meet in common ends. After further exposures they are
  only compared with new edges.
- **Sorting.** Points are found column by column and sorted within their column
  digit by digit. The place of an edge on the sweep line is remembered.
- **Outlines.** Strokes, pads, and regions write their corners into one list that
  is used again. Half circles are kept for the directions that occur most.
- **Lists.** Finished computations give their lists of numbers back to
  `GerberAreaMemory`, which lends them to the next one. They are dropped at the
  end of a projection.
- **Macros.** The image of a macro is kept for one projection and found again by
  the content of its parts, because every flash has its own copy of them.
- **Layers.** Layers with the same primitives share one image. Attributes do not
  count, since they do not change the shape. Only layers with a possible twin
  are kept.

## Acceptance criteria

- Models, native data, diagnostics, and drawings are the same as with 0.4.7, down
  to the last digit and the order of rows.
- Lists that were used before never change a result, and neither does the order
  of computations.
- Macros and layers that differ in any part have their own images. A layer that
  repeats another one still reports its own missing areas.
- No package takes longer to open than with 0.4.7.
