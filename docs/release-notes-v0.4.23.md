# gerber-toolkit 0.4.23

Version 0.4.23 finds the edge of a board in whatever order and direction a file draws its strokes.

## 3D scenes and drawings

- Many programs write the strokes of an outline in the order in which somebody has drawn them. Until
  now, a scene only knew edges whose strokes follow each other in the file. For all others it put
  parts of the edge together several times, so that exported boards lost both of their faces, or it
  showed a rectangle in the size of the board. Now strokes are joined at their ends. Strokes that are
  drawn twice, lie on top of each other, or lead nowhere do not matter.
- The surface of the board in drawings is there for such files as well.
- Arcs of the edge state `startAngle`, `endAngle`, and `sweepAngle`. Exported boards made a whole
  circle of every round corner without them.
- Gaps in the edge are closed with straight lines. When only one or two sides had a gap, a scene
  contained parts of the edge several times.
- A small cutout does not become the board when the strokes around it are loose or have gaps.
- Slots that reach around a part of the board are cut. Until now, they were left out when the
  rectangle around them was larger than half of the board.
- Rings and frames have their windows, even if these take more than half of the board. The file has to
  state the profile for this.
- A cutout that is drawn several times is cut once. In drawings, two of them made none.

## Files that state the profile in a comment

- Older files state their function in a comment, such as `G04 #@! TF.FileFunction,Profile,NP*`. Loops
  of loose strokes now cut the board there, too, as in files with an X2 attribute. This is the same
  in CircuitJSON, in scenes, and in drawings.
- Layers whose file states its function have `isRoleStated: true`.

## Compatibility

- Entrypoints and options are unchanged. New are the angles of arcs in `board.segments` and
  `isRoleStated`.
- Contours in one go are read as before. Where only the name of a file tells that it is an outline,
  loose strokes inside of a board stay drawings and cut nothing.
- Several boards of loose strokes in one file still share one body in 3D scenes.

## Verification

- Invented outlines are mixed at random and have to make the same board as in one go.
- Release gates include the complete package suite, formatter check, feature preservation
  audit, benchmark contract, and npm package dry run.
