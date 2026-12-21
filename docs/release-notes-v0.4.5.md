# gerber-toolkit 0.4.5

Version 0.4.5 reads the files of a ZIP archive one by one, so that a damaged
file no longer costs the others, and recognizes fabrication files by whole
commands instead of single letters. Both follow the structure of the files and
apply to every project.

## ZIP archives

- A file that is damaged in its archive is reported with an
  `ERR_ARCHIVE_INVALID` diagnostic whose `source` names it. The other layers
  open. A damaged companion only gives a warning, and only when its bytes are
  asked for with `decodeAssets: 'full'`.
- An archive that cannot be read is reported under its own name and stays a
  companion while the other entries open. When nothing opens, the load fails
  with the code of that reason and lists every reason in
  `details.diagnostics`.
- An archive inside an archive stays a closed companion beside layers. An
  archive that holds nothing but further archives still fails with
  `maxArchiveDepth`.
- Where the unpacked copy of an archive lies beside it, the unpacked file is
  used. Hidden files are left out.
- The directory of an archive is read once. Files are found through the checked
  directory, not through a second reader with its own idea of the archive.

## Detection of fabrication files

- Files without a known suffix count as fabrication files when they start with
  a command and hold a whole one: a format, unit, or aperture definition, a
  comment that ends with `*`, `M48` on its own line, or a tool definition.
- Lists with part numbers such as `74XX1G04`, encoded keys, and other texts in
  which `G04`, `%FS`, or `T1C2` merely occur are left to their own readers.
- `ProjectLoader.supports()` unpacks no more than the first two kilobytes of a
  file, and nothing of a file with a known suffix.

## Compatibility

- Entrypoints, options, and return shapes are unchanged. `statistics.failureCount`
  also counts archives that could not be read.
- The project loader of `gerber-toolkit/extensions` uses the same detection.

## Verification

- Tests cover archives against the same files as a folder, every payload type,
  stored and deflated files, damaged and unreadable input, limits, nested and
  hidden files, unpacked copies, detection of both kinds, and worker parity.
- Release gates include the complete package suite, formatter check, feature
  preservation audit, benchmark contract, and npm package dry run.
