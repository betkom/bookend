# Audible fixtures

`synthetic-library.json` follows the flat array exported by
[`audible-cli library export`](https://github.com/mkb79/audible-cli/blob/master/src/audible_cli/cmds/cmd_library.py).
All titles, authors and identifiers are invented. Cover paths are invented on
the actual provider's hostname; tests never fetch them.

The schema was checked against a real export without copying its private records.
It uses comma-separated author/narrator and genre strings, booleans, decimal
percentages, runtime in minutes, ISO acquisition dates, optional subtitle/series
fields, ratings, and release dates. Nullable runtime, progress, narrators and
series fields are deliberate. Repeated genre labels are deduplicated.

The cases include marked finished, partial, unread, unknown progress, and both
directions of disagreement between the finished flag and percentage. Acquisition
dates verify that importing a library never creates reading dates. Runtime and
percentage never become measured listening time. Ratings and descriptions aren't
needed by Bookend and aren't stored. Quoted CSV/TSV and malformed inputs are tested
alongside the importer.
