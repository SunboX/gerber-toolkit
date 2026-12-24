# gerber-toolkit 0.4.9

Version 0.4.9 takes the role and the side of a layer from the X2 file function
that a file states about itself. Up to 0.4.8 only the file name decided, although
the parser had read the statement. It also draws large boards many times faster.

## Affected files

- Files whose names tell nothing that the library knows, such as
  `copper_top.gbr` or `board_Legend_Top.gbr`. All of them counted as fabrication
  layers without a side, so the drawing and the native scene of such a board
  stayed empty.
- Paste files with the plain suffix, such as `board-F_Paste.gbr`. They belong to
  their side now and have the role `top-paste` or `bottom-paste`.
- Glue files, assembly drawings, and other fabrication layers. They keep their
  role and tell the side that they state.

## Rules

- `Copper`, `Soldermask`, `Paste`, `Legend`, and `Profile` set the role, also
  when the file name says something else. Copper between both sides stays a
  fabrication layer.
- Programs that write older formats state the function in a comment
  (`G04 #@! TF.FileFunction,...*`). It counts the same.
- Files without such a statement, and those with another function, are named as
  before. The same holds for Excellon files.

The [model format](model-format.md#native-layers) lists the roles.

## Faster drawings

- Copper is marked as open or covered by the solder mask. Up to 0.4.8 every
  drawing compared every shape of all copper layers with every mask opening of
  the board. Now each shape only meets the openings at its place.
- A drawing of single files looks up the copper that it shows, and none when it
  shows a mask or an outline.

An invented board with 47,500 copper shapes and 7,500 mask openings took about
11 s for every drawing, also for that of its outline. Now the whole board takes
about 0.3 s and the outline 5 ms.

## Compatibility

- Entrypoints, options, and return shapes are unchanged.
- The canonical `model` already followed the attribute and stays the same. Files
  that state their function in a comment get the rows and the side of that
  function now.

## Verification

- Tests state every function as an attribute and as a comment, under names that
  tell nothing and names that tell something else, and draw a board of such files
  from both sides.
- Tests compare the lookup of mask openings with a check of all openings, count
  how many openings it meets, and feed it openings without a place or a size.
- More than 200,000 drawings of invented boards with every kind of shape are the
  same as with 0.4.8, character by character.
- Files that KiCad 10 writes with both kinds of suffixes, with and without X2,
  keep all roles except those listed above. Their models and drawings were
  compared with 0.4.8, also under names that tell nothing.
- Release gates include the complete package suite, formatter check, feature
  preservation audit, benchmark contract, and npm package dry run.
