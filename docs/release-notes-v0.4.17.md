# gerber-toolkit 0.4.17

Version 0.4.17 shows clear shapes and silkscreen flashes in 3D scenes as the file draws
them. Until now, only clear areas cut copper, a clear line was even a track, and dots on
the silkscreen were missing.

## Copper

- Everything with clear polarity (`LPC`) cuts copper: flashes of any aperture, lines,
  arcs, areas, and the shapes of blocks.
- It cuts pads, tracks, and arcs as well as areas, also where it reaches over their edge.
- It cuts what the file draws before it. Copper that comes later stays, such as a pad in
  the middle of a gap.
- Copper that falls into pieces is compared with the solder mask piece by piece.

## Silkscreen

- Flashes are drawn, such as the dot beside the first pin of a part.
- Clear shapes cut the lines, arcs, areas, and flashes before them. Texts that are cut out
  of an area can be read, and lines that a program cuts free around pads have their gaps.
- A clear area no longer cuts what the file draws after it.

## Compatibility

- Entrypoints, options, and return shapes are unchanged. Scenes of layers without clear
  shapes and without silkscreen flashes are the same as before.
- What is left of a copper track or arc is in `polygons`, with its holes. On the silkscreen
  it is in `fills` with `isStroke: true`. `pcb-scene3d-viewer` 2.1.4 draws such a piece as
  wide as a whole line and keeps the holes of silkscreen areas in exports.
- `drillCutouts` of the silkscreen no longer hold clear areas.
- The package holds the scope of the library, but no longer the designs of single changes.
  They stay in `spec/` of the repository.

## Verification

- Scenes of random layers with every kind of shape, dark and clear, are compared with the
  order of the file at thousands of points.
- A layer with 100,000 tracks and no clear shape takes 0.02 s, one with 10,000 lines and
  5,000 clear pads 0.3 s.
- Release gates include the complete package suite, formatter check, feature preservation
  audit, benchmark contract, and npm package dry run.
