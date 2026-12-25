# Clear shapes in scenes

## Problem

A Gerber file exposes one shape after the other. A clear shape erases what lies below it,
and later shapes can fill the place again. Drawings and areas followed this order. Scenes
kept the shapes of a layer apart, because a viewer needs every pad and track on its own,
and only clear areas inside of dark ones became holes.

## Considered approaches

1. Compose every layer into one image, as for areas. Pads and tracks would be lost, and
   with them their nets, their holes, and their solder mask.
2. Hand the clear shapes to the viewer as openings of the layer. Openings have no order,
   so they would also cut what comes after them.
3. Cut the later clear shapes out of every dark shape. This is the selected approach. All
   dark shapes together show the same image as the layer.

## Design

- `GerberScene3dDarkShapes` lists the dark shapes of a layer. A shape that no clear one
  touches stays as it is and costs nothing but a lookup by place.
- What is left of a cut pad is the outline of the pad. What is left of a line, an arc, or
  an area is one polygon per piece.
- Few clear shapes are compared directly. When many lie over many dark ones, groups of
  them are joined once. Their sizes are powers of two, so few groups hold everything from
  any place of the file on.
- `GerberScene3dSilkscreenShapes` turns flashes into lines or polygons, since a scene has
  no flashes for the silkscreen.

## Acceptance criteria

- Every place of a scene is dark if the last shape of the file that covers it is dark.
- A strip narrower than 0.001 mm counts as rounding.
- Layers without clear shapes do not change and take no longer.
- Damaged shapes neither cut nor stop a scene.
