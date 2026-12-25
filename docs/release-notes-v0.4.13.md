# gerber-toolkit 0.4.13

Version 0.4.13 draws every part of a macro pad in the color of its pad.

## Pads made of macros

The style sheet of a drawing listed the parts of a macro for every place that copper
can have: visible, under solder mask, in an opening, or on the other side. Now the
parts take the colors of their flash, so all of them look like one pad.

- Outlines (primitive 4) had the color of large copper areas. On the other side of a
  board, pads of own shape were almost invisible, and the rounded pads of KiCad looked
  like empty frames. Under solder mask they had a color of their own as well.
- Parts that clear others (exposure off) are empty in every place. The hole of a ring
  was filled with copper on the visible side.
- A macro that clears copper (`LPC`) clears all of it, also under solder mask.
- Colors that a page gives to a flash reach the parts of its macro, for example on the
  silkscreen.

## Compatibility

- Entrypoints, options, documents, and native models are unchanged.
- The elements and classes of a drawing are the same as in 0.4.12. Only its style
  sheet is different, and it is 1,300 characters shorter.

## Verification

- An invented pad with every kind of macro part is compared with a simple pad on both
  sides, under solder mask, and on the silkscreen.
- 56,000 drawings of invented boards and 1,200 drawings of real packages have the same
  elements as with 0.4.12. Only outlines and cleared parts of macros changed their
  look.
- Release gates include the complete package suite, formatter check, feature
  preservation audit, benchmark contract, and npm package dry run.
