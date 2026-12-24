# gerber-toolkit 0.4.11

Version 0.4.11 draws arcs along the way that a file states, reads drill files in
the Gerber format, and draws slots as wide as their tool. A click no longer hits
what a viewer hides.

## Arcs

- Half circles against the clock were drawn on the wrong side of their ends.
- Circles in one piece were missing. Only a dot was left at their start.
- Boards keep their round edges. A round board had no surface in the drawing and
  in the native scene, round cutouts were missing, and round corners were cut
  straight.
- A drawing is as large as its arcs. Up to 0.4.10 the whole circle counted, so a
  flat curve could shrink a board to a corner of the drawing.
- In the mode for single quadrants (`G74`), an arc that ends where it starts is a
  dot.

## Drill files in the Gerber format

Some programs can write drill files with Gerber commands, such as KiCad with
`board-PTH-drl.gbr`. They counted as artwork that no board shows. With `npth` in the
name or the ending `.drl`, their numbers gave holes without a size, so far away that
a board could shrink to a dot. Now both formats give the same holes.

- The X2 file functions `Plated` and `NonPlated` make a file a drill layer and
  state its plating, also in the comments of an Excellon file. `Drillmap` stays a
  drawing.
- A flashed circle is a round hole. Strokes and oval flashes are slots.
- Shapes that no round tool leaves in one go stay artwork of their layer, in the
  color of the holes.

## Slots

Round holes have a fine edge, and its width also held for slots. Every slot of an
Excellon file was a hairline. Slots have the width of their tool now.

## Clicks

- `PcbInteractionIndex.hitTestItems()` leaves out `hiddenLayers`, named by id or by
  file, and `hiddenObjects` such as `tracks`. A drawing of chosen layers shows them
  even while they are hidden, so clicks hit them.
- Lines, arcs, and slots are hit where they are drawn, and flashes in their whole
  area. Before, the rectangle around the ends of a track or an arc counted.

## Switches of a viewer

Groups of silkscreen, solder mask, and paste have the classes `pcb-silkscreen`,
`pcb-solder-mask`, and `pcb-solder-paste`, like the drawings of the other
toolkits. Viewers that fade or hide objects by class reach them now.

## Compatibility

- Entrypoints, options, and return shapes are unchanged. Clicks take two more
  options.
- Native layers differ only for drill files in the Gerber format, whose holes have
  no `tool`, and for the dots in the mode for single quadrants.
- Drawings differ in their arcs, in the classes of three kinds of layers, and in
  three rules of their style sheet.

## Verification

- Tests follow the drawn paths by the rules of the SVG specification. Of 17,000
  random arcs, 0.4.10 drew every fourth one wrong, and this version none.
- Tests read the same holes from both formats and compare models, drawings, and
  scenes.
- 28,000 drawings and scenes of invented boards without arcs are the same as with
  0.4.10, apart from the classes and rules named above.
- Release gates include the complete package suite, formatter check, feature
  preservation audit, benchmark contract, and npm package dry run.
