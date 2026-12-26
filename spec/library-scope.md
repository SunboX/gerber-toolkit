# Library Scope

`gerber-toolkit` is the Gerber/Excellon source adapter in the common ECAD toolkit
family. Its default boundary is a canonical CircuitJSON document or project
envelope; exact fabrication details remain available through explicit native
extensions.

## In scope

- RS-274X Gerber and Excellon parsing.
- Standard apertures, macros, aperture blocks, step-repeat, polarity,
  transforms, and attributes.
- Drill hits, routed slots, and routed arcs, from files in the Excellon and the Gerber
  format, with the plating of every tool.
- Rows, repeated patterns, and milled circles of Excellon files as the holes that they make.
- Excellon numbers with and without a decimal point, by the digits that the file states.
- Bare copper by the exact openings of the solder-mask files.
- Arcs along the way that a file states, in drawings, clicks, scenes, and areas.
- `{ name, data }` project entries and bounded ZIP expansion, one archive level
  deep and without losing readable layers to a damaged file.
- Canonical CircuitJSON projection for representable PCB geometry, physical
  mask/polarity state, and explicit X2 ownership/connectivity facts.
- Areas of any drawable artwork, computed without failing on nearly equal edges;
  an area that still fails is reported and costs no other layer.
- Strokes and oval pads with round ends in every computed area, the same shape the
  native renderer draws.
- Common immutable envelopes, assets, diagnostics, errors, progress,
  cancellation, archive limits, workers, and capability discovery.
- Progress by the usual loading time, within each file and within the board that all
  files form.
- Shared CircuitJSON rendering, interaction, query, manufacturing, simulation,
  and 3D scene services.
- Exact 0.1.21 native parser/rendering/scene compatibility at `/extensions`.
- Provenance-bound feature-preservation and performance regression gates.

## Out of scope

- CAM editing or manufacturing-rule certification.
- Inventing connectivity, component, schematic, or assembly semantics absent
  from fabrication files. Explicit X2 `TO.C`, `TO.P`, and `TO.N` facts are in
  scope and are not inference.
- Component-body reconstruction from Gerber packages alone.
- Server-native binaries, native GUI bindings, or network parsing services.

Unsupported operations must be reported as unavailable capabilities or typed
errors; they must not return fabricated placeholders.
