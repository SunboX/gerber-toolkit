# gerber-toolkit 0.4.14

Version 0.4.14 shows bare copper where the solder-mask file is open, and reads milled
arcs and the plating of every tool from Excellon files.

## Solder mask

- The exact shapes of a mask file decide which copper is bare. Until now, openings made
  of macros and polygons did not count, so the rounded pads of KiCad looked covered. The
  same holds for openings that clear shapes cut, that several shapes form, or that lie
  inside of a block.
- A pad is bare when openings leave more than half of it free. A track or an area has to
  lie in openings as a whole.
- Pads with a hole are bare in 3D scenes when the mask is open over them. Vias follow the
  same rule: they are covered unless the file opens the mask over their hole. Until now,
  scenes covered every via on a side with a mask file.
- A mask file without any opening covers its side.

## Pads in 3D scenes

- Pads that are neither circles nor rectangles have their exact copper in
  `outlineRegions`: macros, polygons, apertures with a hole, and scaled or mirrored
  flashes. Until now, a scene showed the box around them. Equal pads share one outline,
  so large boards need little memory for them.
- A hole belongs to its pad even if the drill file rounds its place, up to a thousandth
  of an inch. Every hole belongs to one pad.
- A flash that clears copper is no pad anymore.
- Silkscreen keeps away from the outline of a pad on its own side, no longer from the
  pads of the other side.

## Excellon files

- `G02` and `G03` mill arcs, with a radius (`A`) or a center (`I`, `J`), as part of a
  circle or as a full one. An arc is a row of slots, as in Gerber drill files. Until now,
  it was one straight slot between its ends.
- A tool that is lifted (`M16`, `M17`, `G05`) does not cut, and `G00` only moves it.
- Every tool has the plating that its file states before it, as KiCad writes it for
  files with plated and other holes: `; #@! TA.AperFunction,NonPlated,NPTH,ComponentDrill`.

## Compatibility

- Entrypoints, options, and documents are unchanged.
- Pads of scenes state `hasTopSolderMaskOpening` and `hasBottomSolderMaskOpening` for
  every side with a mask file, and tracks, arcs, and areas state `solderMaskOpening`
  where they are bare.
- Scenes need pcb-scene3d-viewer 2.1.3 to show milled arcs, because their slots overlap.
  Older versions fill parts of them again.

## Verification

- Bare copper and the outlines of pads are compared with what the invented files state:
  pads of any form on both sides, in blocks, beside clear shapes, and with holes.
- Random arcs have to lie on their circle, whether a file states a radius or a center.
  Arcs of both drill file formats have to give the same holes.
- Release gates include the complete package suite, formatter check, feature
  preservation audit, benchmark contract, and npm package dry run.
