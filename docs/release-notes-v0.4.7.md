# gerber-toolkit 0.4.7

Version 0.4.7 gives strokes and oval pads their round ends in every computed area.
Up to 0.4.6 both half circles of a stroke were cut into it instead of added to
it. A stroke of 10 mm with a pen of 2 mm covered 16.9 mm² instead of 23.1 mm².

## Affected areas

- Copper, legend, and other artwork that has to be composed. This is the case for
  layers with clear exposures, for file and image polarity, and for strokes in
  aperture blocks. Strokes that meet at a corner left a gap there.
- Mask openings drawn as strokes or oval pads. Copper under their ends counted as
  covered.
- Traces that run into an opening. A trace whose round end reaches into it is now
  split into its covered and its open part.
- Oval pads in all of these places. A pad of 10 mm by 4 mm lost two thirds of its
  area, and one as long as wide was missing.

## Strokes

- A stroke covers every place its round pen reaches.
- A stroke without a length is a dot. It was missing before.
- An arc is filled where its pen reaches over its center. It had a hole or lost
  parts there before.

## Compatibility

- Entrypoints, options, return shapes, diagnostics, and native layers are
  unchanged. Drawings and scenes made from native layers stay the same.
- Layers that need no composition keep their simple rows, except for traces that
  reach into a mask opening. Oval pads completely in an opening keep theirs now.
- Composed layers cover more and mostly have fewer rows, since strokes that meet
  are one area now.
- The box of a component can grow slightly when arcs or aperture blocks belong to
  it.

## Verification

- Tests compare lines, arcs, oval pads, openings, and layers of random strokes with
  the shape a round pen draws. All of them fail with 0.4.6.
- Release gates include the complete package suite, formatter check, feature
  preservation audit, benchmark contract, and npm package dry run.
