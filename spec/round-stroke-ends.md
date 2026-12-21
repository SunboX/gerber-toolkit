# Round stroke ends

## Problem

A Gerber stroke is drawn with a round pen, so it ends in a half circle around its
first and its last point. The projection builds an outline for every stroke of a
layer that has to be composed, and for every mask opening. Up to 0.4.6 the half
circles of this outline ran through the stroke instead of around its ends. A
stroke became shorter by its width and had a notch at both ends, so strokes that
meet left a gap.

Oval pads use the same outline. A pad of 10 mm by 4 mm kept 11.5 mm² of its
36.6 mm². Strokes without a length and oval pads as long as wide have no
direction, so they were left out. The inner side of an arc turned around when the
pen reached over the center, which cancelled covered places.

The native renderer was right all along, since it leaves the ends to SVG.

## Considered approaches

1. Turn the half circles of the old outline around. Strokes without a direction
   and arcs with a pen over their center stay wrong.
2. Join every stroke from its body and two circles. This is right, but it triples
   the shapes the area computation has to join in large layers.
3. Build one outline that runs around everything the pen reaches. This is the
   selected approach.

## Design

`GerberCircuitJsonRoundStroke` builds the outlines and knows two shapes.

- A line is one half circle around each end. The straight sides connect them, and
  without a length the two halves are a dot.
- An arc is its outer side, a half circle around the end, its inner side, and a
  half circle around the start. All parts run around the covered places in the
  same direction, so none of them cancels another one where they overlap. The
  inner side stops at the center of the arc and never passes it.

An oval pad is a line between the centers of its half circles. Its length is zero
when the pad is as long as wide.

Lines of an aperture macro are rectangles by definition and keep their own
outline.

## Acceptance criteria

- A composed area covers a place exactly when the round pen of the last stroke
  over it was dark, up to the corners that stand for a circle. This holds for
  lines and arcs of every length and direction, and for oval pads.
- Strokes without a length and oval pads as long as wide are dots.
- Arcs are filled where the pen reaches over their center.
- Strokes that meet at their ends become one area without a gap.
- Copper under the round end of an opening is open, and a trace is split where
  its round end reaches into an opening.
- Native layers and the drawings made from them do not change.
