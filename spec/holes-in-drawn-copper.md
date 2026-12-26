# Holes in drawn copper

## Problem

A viewer cuts holes out of pads and areas, but not out of tracks. Scenes therefore end a track flat
in front of a hole, over its whole width, because the pad of the hole covers the rest. Files can
also draw a pad as a stroke with a round pen. Then there is no pad below, and the flat ends removed
the copper around the hole.

## Considered approaches

1. Turn strokes with a hole into pads. A pad has one hole, but a stroke can have many, and arcs and
   painted pads have no shape of a pad.
2. Turn strokes with a hole into areas without it. The copper is right in every viewer, but large
   boards get slow. A viewer compares areas that overlap with each other, and an area painted with
   thousands of strokes took three times as long.
3. Keep the stroke and name the holes in it. A viewer cuts tracks fast, and it decides itself how.
   This is the selected approach. Strokes that clear shapes have cut are areas anyway, so they lose
   the holes as in the second approach.

## Design

- `GerberScene3dDrilledStrokes` looks up the holes that a stroke meets. A stroke without holes costs
  nothing but this lookup.
- A track stays as it is when a single pad at the hole covers its gap, and when what remains of it
  does not lie over the hole. `GerberScene3dHoleCopper` answers that by the distance to the edges of
  the pad, without comparing polygons.
- All other tracks, arcs, and dots name the holes that they meet.
  `GerberScene3dDrillGeometryBuilder` leaves tracks with named holes whole.
- A track that is narrower than a round hole keeps its distance from it, unless copper surrounds the
  hole. At a slot, that distance would be as long as the slot, whatever its direction. A track there
  names the slot.
- The outline of a round hole touches its circle from outside with 48 sides, and it is 0.0002 mm
  larger. A viewer that cuts the same hole again finds nothing left to cut.
- A viewer sees by the sizes of a pad whether the wall of its slot is copper. In drawn copper there
  are no such sizes, so the pad of a plated slot states `barrelOnly` where copper surrounds the slot
  in one of the layers. Files that tell nothing about plating also hold routed cutouts. They have no
  copper around them, so their walls stay bare.

## Acceptance criteria

- Drawn pads with round holes and slots show the same copper as flashed pads of the same size, at
  every angle, as arcs, and with several holes.
- Plated slots have a wall of copper in drawn pads as in flashed ones.
- No stroke lies over a hole. Tracks that end in a flashed pad may touch its hole as before.
- Boards without drawn copper around holes keep their scene.
- Boards with 5,000 flashed pads per side take about as long as before.
