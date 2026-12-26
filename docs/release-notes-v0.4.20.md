# gerber-toolkit 0.4.20

Version 0.4.20 reads the rare commands of Excellon drill files. Until now, some of them lost holes,
and others became holes that no file states.

## Drill files

- `R5X2.54` drills five more holes in a row, each one step behind the last. Until now, it became
  one hole at a wrong place.
- `G93X5.0Y5.0` moves the zero point of all places after it and drills nothing. `G91` and `ICI,ON`
  make places count from the last one.
- A slot can leave out an axis that stays the same, as in `X10.0Y5.0G85X12.0`. Until now, it became
  a hole. `G87` makes slots as well.
- `G32` and `G33` mill a circle, and `G84` drills one. Its hole now has the size that the file
  states, not the size of the tool.
- `M25`, `M01`, `M02X10.0Y0`, and `M08` repeat a pattern of holes, which can be mirrored and can
  exchange its axes. The codes that the older format has for this are read as well.
- `T2F200S65` picks up its tool. Until now, the holes after it kept the size of the tool before.
- Pauses such as `G04X5.0`, parking places such as `M00X50.0Y50.0`, and camera targets such as
  `G35X5.0Y5.0` are no holes any more.
- The first hole of a file can leave out an axis, which is zero then. Until now, it was missing.
- Only the machine knows the holes of texts (`M97`, `M98`), stored patterns (`M99`, `P`), and
  groups (`G39`, `G82`, `G83`). These commands now give a warning and no invented holes.

## Compatibility

- Entrypoints, options, and return shapes are unchanged.
- Drill files without these commands have the same holes and slots as before. The coordinates of
  `G85` slots in inches now have six decimals, like those of all other holes.
- The `diagnostics` of a drill layer were always empty. Now they can hold a warning.

## Verification

- Random files write holes, rows, and slots in short and in full, and both have to give the same
  holes.
- Drill files that KiCad writes in all of its number formats give the same holes as before.
- Release gates include the complete package suite, formatter check, feature preservation
  audit, benchmark contract, and npm package dry run.
