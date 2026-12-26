# gerber-toolkit 0.4.20

Version 0.4.20 reads the rare commands of Excellon drill files, and metric files whose numbers
leave out the decimal point. Until now, some commands lost holes, others became holes that no file
states, and all holes of such metric files were at wrong places.

## Numbers without a decimal point

- `X12500` in a file with `METRIC,TZ` is 12.5 mm. Until now, it was 1.25 mm: metric files have
  three decimals unless they state others, and the reader took four. Files in inches, files with
  decimal points, and files that state `;FILE_FORMAT` were right before.
- The digits behind the unit count, as in `METRIC,TZ,000.000`, `METRIC,LZ,0000.00`, and
  `INCH,TZ,00.0000`. So do those of the comment that KiCad writes, such as
  `; FORMAT={3:3/ absolute / metric / keep zeros}`.
- `M71` and `M72` change the digits together with the unit.
- A damaged number of digits, such as `;FILE_FORMAT=999999999999:4`, is skipped. Until now, it
  stopped the reader.

## Commands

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
- Other drill files have the same holes and slots as before. The coordinates of `G85` slots in
  inches now have six decimals, like those of all other holes.
- The `diagnostics` of a drill layer were always empty. Now they can hold a warning.

## Verification

- Random files write holes, rows, and slots in short and in full, and both have to give the same
  holes.
- The drill files that KiCad writes of 20 boards give the same holes in all eight of its number
  formats.
- Two checksums of the benchmark are new, because its input holds a metric drill file without
  decimal points. Apart from the places of its holes, the results are the same as before.
- Release gates include the complete package suite, formatter check, feature preservation
  audit, benchmark contract, and npm package dry run.
