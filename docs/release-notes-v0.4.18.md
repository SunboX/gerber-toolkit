# gerber-toolkit 0.4.18

Version 0.4.18 makes 3D scenes of boards with many pads smaller and builds them faster.

## Scenes

- `drillCutouts` of the silkscreen only hold the pads and holes that the silkscreen of the
  side comes near. All others cut nothing. Until now the list had every pad and hole of the
  board, which was most of a scene.
- Whether the solder mask leaves a pad free is computed faster. A pad that lies in one
  opening as a whole no longer needs an exact comparison of both shapes.
- `PcbScene3dScenePreparator.sceneDocument()` returns the part of a native document that its
  scene is built from. An app that prepares scenes in a worker copies less data to it: inner
  copper, paste, and drawings keep their names, but not their shapes.

## Compatibility

- Entrypoints, options, and return shapes are unchanged. Apart from the cutouts that touch
  no silkscreen, scenes are the same as before.
- A viewer may draw the silkscreen up to one mil wider on each side than the scene states.
  The cutouts for that are in the list as well.

## Verification

- Random pads, holes, and lines are compared with the cutouts of their scene at many points.
- Random pads and openings of the mask have to give the same answer as the exact comparison.
- The scene of a board with 16,000 pads takes 0.6 instead of 0.9 s and has 9.7 instead of
  20.1 MB. The document for it has 21.9 instead of 82.5 MB.
- The scene of a board with 5,000 rounded pads on each side takes 0.3 instead of 0.6 s and
  has 2.4 instead of 12.2 MB.
- Release gates include the complete package suite, formatter check, feature preservation
  audit, benchmark contract, and npm package dry run.
