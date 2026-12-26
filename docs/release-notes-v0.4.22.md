# gerber-toolkit 0.4.22

Version 0.4.22 lets CircuitJSON rows tell whether copper is a pad, a track, a via, or an area.

## CircuitJSON

- Some copper becomes a row whose type tells something else: pads of an unusual shape and copper that
  the solder mask covers in part are areas (`pcb_copper_pour`), and the rings of vias are pads
  (`pcb_smtpad`). Such rows now state `source_type` with `pad`, `track`, or `via`, by the same rules
  as the drawing and clicks. All other rows stay as they were.
- Notes on the solder mask and the solder paste name their layer in `source_layer`, such as `F.Mask`.
  This also works for files that tell their layer by their name only.
- Together with `circuitjson-toolkit` 1.4.33, a host that hides pads, tracks, vias, the solder mask, or
  the solder paste also leaves them out when it selects everything in an area.

## Drawing and clicks

- Outlines belong to the category `page` of the option `hiddenObjects`, drawings for the fabrication
  and drill maps to `fabrication`. Until now, both could be clicked although a host had hidden them.
- Layers with such drawings have the class `pcb-fabrication`. It changes no colors.

## Compatibility

- Entrypoints and options are unchanged. New are the two fields and the class.
- A layer with clear shapes or a negative image is one composed area in CircuitJSON. It cannot tell
  its pads, tracks, and vias apart, so its rows state nothing.
- Copper layers between both sides have no category in the drawing, as before.

## Verification

- An invented package has every kind of copper three times: below the mask, in an opening, and half in
  one. Rows, drawing, and clicks have to agree for each of them.
- Release gates include the complete package suite, formatter check, feature preservation
  audit, benchmark contract, and npm package dry run.
