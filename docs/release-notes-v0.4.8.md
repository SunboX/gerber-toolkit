# gerber-toolkit 0.4.8

Version 0.4.8 computes the areas of a layer in less than half of the time. All
results are the same as with 0.4.7, down to the last digit and the order of rows.

## What is faster

- Opening packages with many strokes, pads, and regions that have to be composed:
  layers with clear exposures, legend and other artwork with macros or polygons,
  file and image polarity, solder masks, and board outlines.
- Packages that flash the same aperture macro many times. Its image is computed
  once, not once per flash.
- Archives that hold the same fabrication data more than once. Equal layers share
  one image.

## How

- Edges are sorted into cells in one pass, and pairs that cannot meet are left
  after one or two tests.
- Edges that are known to keep clear of each other are not compared again after
  a clear exposure.
- Points are sorted digit by digit within narrow columns instead of by comparing
  pairs.
- The lists of a finished computation are used again by the next one, and
  outlines are written without an object for every corner. That leaves much less
  memory to clean up.

See [Faster layer areas](../spec/faster-layer-areas.md) for the design.

## Compatibility

- Entrypoints, options, return shapes, diagnostics, rows, and native layers are
  unchanged.
- The package grew from 830 kB to about 869 kB. Unused private code of the
  projection was removed.

## Verification

- Tests compare computations with fresh and with used lists, settled edges with
  and without that knowledge, and macros and layers together and alone.
- Invented documents with every kind of shape, transform, hole, and polarity were
  projected with 0.4.7 and 0.4.8. All of them gave the same rows and diagnostics.
- Release gates include the complete package suite, formatter check, feature
  preservation audit, benchmark contract, and npm package dry run.
