# gerber-toolkit 0.4.19

Version 0.4.19 keeps the silkscreen of 3D scenes whole over copper below solder mask.

## Scenes

- Silkscreen is printed on the solder mask. A pad or via that the mask covers no longer cuts its
  shape out of the silkscreen, only its hole. Until now, the silkscreen had gaps over such pads,
  although nothing there is bare.

## Compatibility

- Entrypoints, options, and return shapes are unchanged.
- Bare pads and vias cut the silkscreen as before, and so do all pads and vias of a side without
  a solder mask file.

## Verification

- Covered and bare pads and vias are compared with the cutouts of both sides of their scene.
- Release gates include the complete package suite, formatter check, feature preservation
  audit, benchmark contract, and npm package dry run.
