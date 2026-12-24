# gerber-toolkit 0.4.12

Version 0.4.12 lets a progress bar follow the loading time of a package, also while a
single large layer is read.

## Progress within a package

- `ProjectLoader.loadAsync()` takes `documentProgress: true`. Its rows then name the
  step that the running file is in (`document`) and state the work of the whole
  package (`work`).
- Every file tells how much of it is read. Afterwards the board that all files form
  tells how many of its layers have become CircuitJSON elements. Rows follow at most
  every 50 milliseconds.
- The steps count with the time that they usually take, measured with packages of up
  to 10 MB. Files of an archive count with their unpacked size.

## Compatibility

- Documents, native models, and drawings are the same as in 0.4.11. Without the option
  the rows are the same as well.
- `WorkProgress` and `ProjectProgress` of circuitjson-toolkit are part of
  `gerber-toolkit/parser` and `gerber-toolkit/project`, like all common classes.
- The package needs circuitjson-toolkit 1.4.32.
- Development plans are no longer part of the npm package.

## Verification

- Tests load invented packages as files and as an archive. The work never goes back,
  no single step is a large part of it, and a listener does not change the result.
- Release gates include the complete package suite, formatter check, feature
  preservation audit, benchmark contract, and npm package dry run.
