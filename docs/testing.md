# Testing and Performance

Run the complete package gates with:

```bash
npm test
npm run check:features -- --strict
npm run benchmark
npm run check:format
```

The tests cover the shared parser/project behavior contract, direct ZIP input,
archive safety and limits, damaged and unreadable archives beside readable
input, detection of fabrication files by whole commands, immutable CircuitJSON
envelopes, progress, cancellation, workers, typed errors, the native
compatibility API, renderer and 3D behavior, packed-install conformance, and
provenance-bound feature evidence.
Fidelity regressions cover ordered polarity, physical board domains,
solder-mask coverage, X2 ownership, aperture/macro/block geometry, modal Gerber
operations, arc extrema, Excellon units, slots, and arcs, descriptor-safe inputs, and
worker/direct byte ownership. Outline-specific coverage includes D02-separated
frames, step-repeat draw-run identity, transparent containment nodes, concave
crossings, 140,000-segment chain flattening, and bounded 8,000/16,000-segment
scaling.

Areas are tested in three ways. Random edges are split by the area computation
and by a plain one with whole numbers of any length, and both have to agree.
Joined, cut, and intersected images are checked at sample points and for closed
borders that do not cross. Invented layers that earlier versions could not
compute have to open completely, and layers with a forced failure have to be
reported without costing the others.

Strokes and oval pads are compared with the shape a round pen draws, which the
tests work out from the distance to the center line and not from a polygon.
Lines and arcs of every length and direction, pens that reach over the center of
their arc, openings, and layers of random dark and clear strokes are covered.

Reuse is tested for its results, not for its speed. The same images are computed
with fresh and with used lists, settled edges with and without that knowledge,
and macros and layers together and alone. Each pair has to agree exactly.

The style sheet of a drawing is read: shapes are translucent through their colors,
and no rule sets `opacity`. An invented pad with every kind of macro part is drawn on
both sides, under solder mask, and on the silkscreen. Tests decide between the rules like
a browser: a pad made of a macro has to look like one without, and everything that clears
copper has to be black in its mask.

The shapes of pads are compared with the rules of the Gerber format. For every macro part,
aperture, hole, block, and transform, tests name points that have to be covered and points
beside the pad. The drawing, the export, and the frame of the pad have to agree with them.
Blocks hold every kind of shape and other blocks. Their shapes, one by one, have to make the
image of the block, and scenes have to show them where the block puts them.

Arcs are compared with the circles that a file states. The tests follow the drawn
paths by the rules of the SVG specification, so an arc on the wrong side or one
that browsers leave out is noticed. Round boards, cutouts, and corners are checked
in drawings, scenes, and the canonical model.

Drill files in the Excellon and the Gerber format have to give the same holes,
drawings, scenes, and models. Clicks are tested with hidden layers and kinds of
objects, beside slanted lines, and inside rings. Turned and round pads, pads with openings,
areas, and blocks name points on the shape and points that lie only in its frame.

Progress is tested with an invented package, as files and as an archive, on a clock
that gives a row for every report. The files come one after the other and then the
board, the work never goes back, no single step is a large part of it, and a listener
does not change the result.

Shapes are looked up by place. Tests compare that lookup with a check of all shapes and
count how many shapes it meets, which does not depend on the load of the computer.

Bare copper is tested with mask files whose openings are macros, polygons, blocks, and
rows of shapes, and with mask that is drawn again over an opening. Pads of any form have
to have the outline that their file states, and their holes have to stay in place. The
arcs of a drill file have to lie on their circle, whatever way the file states them, and
a lifted tool must not cut.

Clear shapes of scenes are tested with random layers of flashes, lines, arcs, areas, and
blocks. At random points, a scene has to be dark where the last shape of the file that covers
the point is dark. Both ways of cutting have to agree with this rule.

The edge of a board is tested with invented outlines whose strokes are mixed and turned round. They
have to make the same board as in one go, with the same area and the same cutouts. Edges that are
drawn twice or in pieces, strokes that lead nowhere, gaps, and several boards in one file have tests
of their own. Arcs have to start and end by their angles where their ends lie.

Holes in drawn copper are tested with strokes, arcs, dots, and pads painted with many narrow
strokes. At places all over both sides, a scene has to show copper where a shape of the file lies
outside of the holes, and no stroke may lie over a hole. Drawn pads are also compared with flashed
pads of the same size. The helpers that invent the copper and read the scene do not use the tested
code.

`npm run benchmark` compares production canonical parsing, project loading,
interaction lookup, rendering, and cloning workloads against the immutable
0.1.21 baseline. It enforces both relative regression limits and absolute time
ceilings, so a slow implementation cannot pass merely because its baseline is
also slow.

Tests use synthetic Gerber, Excellon, and ZIP payloads generated in code.
Production fabrication packages and source-derived fixture names must not be
committed.

The published runtime is held below a 1,010 kB unpacked package envelope. That
budget includes the area computation, which replaces a dependency of 744 kB with
130 kB of source, the browser-safe ordered polygon compositor, the search for the
edge of a board among loose strokes, and the shared
CircuitJSON convergence surface; tests, benchmark fixtures, scripts, development
plans, designs of single changes, and frozen development baselines remain excluded from
the tarball.

Excellon files state the same holes in many ways. Random files write them in short, with rows,
relative places, and moved zero points, and have to give the same holes as every place in full.
Repeated patterns are compared with places that are worked out by hand. Files with every header
that states digits leave out the decimal points, and have to give the same holes as with them.

Scenes only list cutouts near the silkscreen. Points on random lines have to be cut wherever
a pad or a hole lies below them. Over covered pads and vias, only the hole may be cut. The scene document has to make the same scene as the whole
document, with and without an outline file, and must not change it.
