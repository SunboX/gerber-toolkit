# gerber-toolkit 0.4.16

Version 0.4.16 lets clicks hit a shape only where it is drawn. Until now, turned, round,
and ring-shaped pads were hit in the whole rectangle around them.

## Clicks

- `PcbInteractionIndex.hitTestItems()` compares a point with the area of a pad, the same
  one that drawings and exports use. The space beside a turned bar, the corners around a
  round pad, the opening of a ring, and the gaps of a thermal pad no longer count.
- Areas are hit within their border, not in the empty part of their frame.
- Round drill hits are round. Slots, lines, and arcs were exact already.
- A flashed block is hit on its shapes, not between them.
- The tolerance is still 0.2 mm unless the caller states another one. It counts from the
  edge of the shape.

## Compatibility

- Entrypoints, options, return shapes, and the `bounds` of items are unchanged.
- Copies of items are still only known by their bounds, and so are shapes with damaged
  numbers.

## Verification

- Tests name points on turned, round, and open pads, areas, holes, and turned blocks, and
  points that lie only in their frame.
- The area of a shape is worked out when a point first lies in its frame. An area with
  100,000 corners then takes 3 ms per click, and 36,000 pads take as long as before.
- Release gates include the complete package suite, formatter check, feature preservation
  audit, benchmark contract, and npm package dry run.
