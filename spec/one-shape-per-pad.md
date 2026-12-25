# One shape per pad

## Problem

A flash of a Gerber file can have several parts: an aperture macro, a standard
aperture with a hole, or a block. Exports composed these parts into one image. The
renderer drew every part as an element of its own. Pads are translucent, so parts that
overlap were darker, and cleared parts had to be painted in the color of the page. Lines
had round ends, and thermal pads and target marks were discs.

Drawings, exports, and bounds also had their own code for the same shapes. It disagreed
about what a part turns around.

## Considered approaches

1. Give the group of a pad the opacity instead of its parts. A browser then paints every
   pad on a surface of its own, which takes many times as long, and cleared parts still
   hide what lies below them.
2. Draw a mask for every pad with cleared parts. Drawings grow, and browsers are slow
   with many masks.
3. Draw the image that exports use as one path. This is the selected approach.

## Design

- `GerberFlashParts` is the only place that knows the parts of a flash and the shapes
  that these parts are. Drawings, exports, and bounds use it.
- `GerberCircuitJsonCopperImageProjector.flashImage()` composes the shapes of a flash
  before it is mirrored, turned, scaled, and moved.
- `GerberSvgFlashPath` writes this image as a path. Sides along the same circle become
  arcs, so a drawing is round at every size.
- Flashes with the same shape share their image and their path while a drawing or a
  model is made.
- A simple aperture stays a circle, a rectangle, or a polygon.
- The parser splits a flashed block with clear shapes into dark and clear flashes, because
  the shapes of a block join those of the layer.
- `GerberBlockShapes` lists the shapes of a block as shapes of the layer. Scenes and the
  comparison with the solder mask use it, since they need every pad and track on its own.

## Acceptance criteria

- A pad is one element in one color, in every place and under solder mask.
- Drawings, exports, scenes, and bounds agree about every part, mirrored, turned, and
  scaled.
- Cleared parts and holes show what lies below the pad.
- A drawing without macros, holes, blocks, or clear shapes does not change, except for its
  style sheet and its margins.
- Reading, drawing, and converting 20,000 pads takes no longer than before by more than a
  tenth of a second.
