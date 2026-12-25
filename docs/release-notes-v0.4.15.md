# gerber-toolkit 0.4.15

Version 0.4.15 draws every pad as the one shape that its file states. Pads made of
macros had blotches, were too long, or appeared as full discs. Holes of pads were
closed, and mirrored pads lay at the wrong place.

## Pads made of macros

Drawings put the parts of a macro on top of each other. Now a pad is one path with
real arcs, made of the same image that exports use.

- Rounded pads, as KiCad writes them, have one color. Their translucent parts
  overlapped and left darker places.
- Lines (primitive 20) end straight at their two points. They had round ends in
  drawings, so pads were longer than their file states.
- Thermal pads (primitive 7) have their gaps, and target marks (primitive 6) have
  their rings and their cross. Both were full discs.
- Cleared parts (exposure off) are transparent. They had the color of the page and
  hid the board and other layers.
- Every part turns around the origin of its macro. Circles, rectangles, and polygons
  turned around their own center, also in exports.
- Lines and rectangles of old files may have the codes 2 and 22.

## Other pads

- The hole of a standard aperture stays open in drawings.
- Mirrored and scaled pads (`LM`, `LS`) lie at their place. In drawings, rectangles,
  ovals, and polygons were mirrored and scaled around the origin of the board.
- Blocks (`AB`) are mirrored, turned, and scaled around the place of their flash. Their
  clear shapes also clear what lies below the block, and a block with clear polarity
  exchanges dark and clear.
- A block no longer counts as a pad. Pages that hide pads or make them translucent hid
  a whole board of a panel. The shapes of the block tell what they are.
- The frame of a pad fits its shape. Flat pads had square frames, so clicks beside
  them still hit them.

## 3D scenes

- Pads get their outlines from the same image, so lines and turned parts of macros are
  right there too.
- The shapes of a block lie where the block puts them, mirrored, turned, and scaled.
  Until now, scenes showed them as the block defines them.
- What a block clears is no copper, and a block with clear polarity adds none.
- Clear flashes and lines still do not cut the copper of a scene. Only clear areas do.

## Clear shapes

- What clears copper is black in its mask, also under solder mask. Other colors left
  a part of the copper there.
- A mask only holds the shapes that clear something in it, and it is only as large as
  its copper. In a panel, every mask held the clear shapes of all boards.

## Compatibility

- Entrypoints, options, and return shapes are unchanged.
- A macro pad is a `path` with the classes of its flash and `data-macro-name`. It was a
  group. The classes `gerber-macro-…` and `gerber-exposure-…` no longer exist.
- In native layers, all flashes of an aperture made of a macro share their `primitives`.
  They had copies of their own. So copy the parts of a pad before you change them.
- In native layers, a flashed block with clear shapes is a row of dark and clear
  blocks. Bounds of layers and boards are smaller where a flat pad lies at the edge.

## Verification

- A browser paints 37 shapes as they are, mirrored, turned, and scaled, both dark and
  clear. 2.2 million of its pixels are compared with the rules of the format. In 0.4.13,
  208 of 222 pads were wrong in drawings and 42 in exports, now none.
- The outlines of pads in scenes are compared with the same rules. The shapes of random
  blocks, one by one, have to make the image of their block.
- Broken pads are drawn as well: sizes of zero, lines without a length, holes larger
  than their pad, blocks that flash themselves, and targets with a million rings.
- A drawing of 20,000 rounded pads is 7 MB instead of 30 MB. The benchmark drawings look
  the same in every pixel, and the large one is a quarter as long.
- Reading a package with 10,000 rounded pads takes 0.09 s instead of 0.3 s.
- Release gates include the complete package suite, formatter check, feature
  preservation audit, benchmark contract, and npm package dry run.
