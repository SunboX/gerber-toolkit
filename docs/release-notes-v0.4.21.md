# gerber-toolkit 0.4.21

Version 0.4.21 keeps the copper around the holes of drawn pads in 3D scenes.

## Scenes

- Some files draw a long pad with a round pen (`D02`, `D01`) instead of flashing it (`D03`). A hole
  now takes nothing but itself out of such a pad. Until now, the pad lost its copper over its whole
  width: one of 5 x 2 mm with a hole of 1 mm in its middle was missing altogether, one with a slot
  had lost its ring, and one with a hole at an end was cut in half.
- The same holds for strokes with several holes, for pads and areas painted with many narrow
  strokes, and for wide tracks over vias.
- Tracks beside or across a slot without a pad lose nothing but the slot. Until now, they were
  interrupted within a circle around the whole slot.
- Arcs, dots, and strokes that clear shapes have cut no longer cover the holes that they meet.
- Such tracks and arcs stay whole and name their holes in the new field `holes`. PCB Scene3D Viewer
  cuts them out from 2.2.2 on, in the view and in exported boards.
- A plated slot in drawn copper has a wall of copper. Its pad now states `barrelOnly`, as the
  barrels of round holes do among the `vias`. PCB Scene3D Viewer reads this from 2.2.2 on, too.

## Compatibility

- Entrypoints and options are unchanged. New fields are `holes` at tracks and arcs, and `barrelOnly`
  at the pads of plated slots that lie in strokes or areas.
- An older viewer cuts the holes out of strokes below the solder mask only. On bare copper and in
  exported boards, drawn pads then cover their holes.
- Tracks that end in flashed pads, and narrow tracks at round holes without copper around them,
  stay as they were. Boards without such strokes and slots have the same scene as before.
- Large boards take about as long as before. With 5,000 pads per side, a scene takes up to 0.1 s
  longer.

## Verification

- Drawn pads with round holes and slots, straight, turned, and as arcs, are compared with the shapes
  of their file and with flashed pads of the same size.
- Random boards have to show copper wherever a shape of their file lies outside of the holes, and
  nowhere else.
- Release gates include the complete package suite, formatter check, feature preservation
  audit, benchmark contract, and npm package dry run.
