# Bookend

Every book you read or heard, in one reading journal. Bookend merges your reading history from
paper books, Libby, Audible and Spotify, then turns it into shareable quarterly and
yearly recaps.

- **Local-first and private.** Everything stays in your browser (IndexedDB). No account.
- **Import files, not logins.** You download your own exports; Bookend never sees a password.
- **Small, pluggable importers.** Each source is one self-contained module.
- **Open data.** Book metadata comes from [Open Library](https://openlibrary.org).

## Status

| Phase | Scope | State |
| --- | --- | --- |
| 1 | App shell, storage, importer contract, Libby importer, manual books (scan/search; paper, e-book, or audiobook), backup | ✅ in progress |
| 2 | Matching to Open Library works, cross-format merge, review inbox | Partially implemented: ISBN/title matching and Libby/Spotify review are available; full cross-format merging and a unified matching/merge inbox remain planned |
| 3 | Quarterly/yearly recap cards (1080×1920) and sharing | ✅ implemented |
| 4 | Audible importer (audible-cli export) | ✅ JSON, CSV and TSV library files |
| 5 | Spotify importer (extended streaming history) | ✅ importer, runtime-based completion, and review implemented |

## Getting started

```sh
npm install
npm run dev     # http://localhost:5173
npm test        # Vitest, including all fixtures
npm run build   # static PWA in dist/
npm run try-import -- <export file> --source spotify   # or --source libby / audible
```

Requires Node 20+.

In **Add book**, line up the ISBN barcode inside the camera guide or type the
ISBN printed on the book. Continuous autofocus is requested when supported.
Camera access requires HTTPS or localhost. Bookend decodes camera frames locally
with ZXing; only the detected ISBN is used for the Open Library lookup.

## Repo layout

```
app/                 React + Vite PWA
  src/db.ts          Dexie schema: Work, Edition, Event, Read, ImportBatch
  src/importService  store/undo imports, add books manually
  src/openLibrary.ts ISBN lookup and title search
  src/views/         Reads, Loans (Libby only), Recap, Import, Add book, Data (backup + undo)
importers/
  types.ts           the importer contract
  libby/             Libby timeline importer + tests
  audible/           audible-cli library snapshot importer + tests
  spotify/           Spotify extended streaming history importer + tests
fixtures/<source>/   synthetic exports used as regression tests
themes/              recap card palettes (Playful, Ink, Ripple)
```

## Design system

The app follows the supplied Playful reference: a light oat canvas, white cards,
heavy italic Inter, pill controls, black navigation, and hot magenta actions.
Inter is bundled locally and embedded into exported cards. Recaps use Playful
by default, with optional Ink and Ripple themes. See [app/DESIGN.md](app/DESIGN.md) for
shared tokens, responsive rules, and font licensing.

## Reads

**Reads** is the home page: search by title or author, filter by source, status, or year,
and expand a book to view its saved metadata and reading details. The year filter
uses the record’s reading/activity date; choose Undated for books without dates. Manual books
with neither date are **Not started**; a start date without a finish date makes
them **In progress**. A finish date makes them **Finished**. Explicit reviews can
also mark books **Abandoned**; **Did not read** entries are excluded.

Spotify listening appears immediately, with the existing runtime rule determining
automatic completion. Open Libby loans appear as **In progress**, tagged **Libby**
and **On loan**. Borrowing dates are separate from reading dates. Returned loans
need confirmation in Recap before they appear as reads. Loan-duration estimates
never confirm completion. **Loans** appears in navigation only while imported
Libby loan data exists. Expand any book in Reads to review it as In progress, Finished,
Abandoned, or Did not read, and edit its reading dates using the same form as
Recap. A start date without a finish date saves as In progress and stays out of
finished-book totals. Adding a finish date changes it to Finished. Changes update both views. Undo review restores the original recorded
history; a saved-review notice keeps Undo available when a book leaves the list.

Undated manual entries are linked to their entry batches and survive backup/restore;
undoing an entry removes it from Reads. Older undated entries are recovered only
when their saved title identifies a single paper edition. Ambiguous legacy entries
are not guessed.

## Duplicate imports and rereads

Bookend keeps the first entry for a reading occasion, including when the same
book appears in another file, another source or the same batch. It compares
source IDs, Open Library work IDs, normalized ISBNs, or normalized titles and
authors. When an author is missing, the title alone can match.

A start date, Libby borrow date or first Spotify play identifies the occasion
by UTC calendar day. Different days keep separate rereads. If a start is missing,
Bookend compares finish or return dates when both are available. Otherwise it
uses the book identity alone. A saved review can give an Audible book a start
date. Purchase and library dates never count as starts.

A later Libby return can complete an open loan. Spotify files can add new plays
to a known URI. Repeated events are skipped, and a file that adds nothing creates
no undo entry. Undoing a mixed import removes only its new evidence.

### Clean up older imports

Open **Data → Duplicate imports → Check for duplicates** in the browser and
profile that hold your library. The preview counts events, Audible books and
undated manual entries across affected batches. It makes no changes.

Choose **Download backup**, then **Remove duplicates** and confirm. Bookend
replays imports by their saved import time and uses the same matching rules as
new imports. It keeps separate dated rereads, catalogue metadata and import
history. It skips batches with uncertain ordering or evidence needed by a
saved review. An Audible review can stay linked to the first copy of its ASIN.

Cleanup runs in one transaction. If your data changes after the preview,
check again. You can repeat the check after cleanup. To reverse the cleanup,
use **Data → Backup → Restore from file** with the downloaded backup. This
replaces the whole library, including any changes made since the backup.

## Audible imports

Install the Python [audible-cli](https://github.com/mkb79/audible-cli), run `audible quickstart`, select your marketplace and external-browser login, then export your library:

```sh
audible library export --format json --output audible-library.json
```

Choose **Audible** in Import and select that file. JSON is recommended; CSV and TSV also work. Bookend receives the exported library, not your login or CLI authentication file. The import includes unread, partly listened and marked-finished titles. Audible's progress and finished flag are evidence for review; they do not establish a reading date or measured listening time. Confirm a status and enter dates in Reads or Recap to include a book in a dated recap. Reimporting a changed library adds new titles and preserves the original evidence for existing books. You can undo saved imports in Data. Do not put real exports in the repository.

Books appear immediately in **Reads → Audible → Undated**. Expand a book to see
its Audible flag and reported percentage, ASIN, subtitle, narrators, series,
genres and full runtime. Finished flags and percentages can disagree; neither
creates an automatic finish. Missing progress stays unknown. A reported 100%
needs review even when Audible hasn't marked the book finished.

Status reviews in Reads and Recap show **Purchased** when the export supplies a
purchase date, as a reference while entering reading dates. The purchase date
does not fill in the start or finish date.

Bookend keeps the first row for each ASIN, including repeated rows within one
export. Removing a book’s last import removes its review. Source runtime takes priority over catalogue estimates; manually entered
runtime and reviewed catalogue matches are preserved. Audible covers also work
in recap cards and are cached after loading. Backups include all snapshots and
reviews; older Bookend backups remain supported. Audible exports lack separate
reading occasions for rereads of the same ASIN.

The importer has been checked against a real library export, including nullable
runtime/progress fields and finished flags that disagree with percentages.
Only invented records are stored as regression fixtures; see
[fixtures/audible/README.md](fixtures/audible/README.md).

## Spotify imports

Choose **Spotify** in Import and select a JSON file from your unzipped **Extended
streaming history** download. Import files separately. Audiobook rows use the
`audiobook_title` as the book title, `audiobook_uri` as its source identity, and
`ms_played` as actual listening time. Chapter details are retained as evidence.
Music and podcasts are skipped, along with zero-time plays. Positive listening
still counts if a chapter was skipped; a chapter ending never confirms a book finish.

In Recap, sessions are grouped by audiobook URI across imported history. Overlapping
exports count each play once. Open Library looks for missing metadata; use the
book review to choose an exact ISBN match or enter your edition's full runtime.
The export itself supplies neither author nor runtime.

A book automatically counts as finished once listening time reaches **runtime minus
five minutes**, including totals above runtime. The first and last listening dates
supply its default start and finish dates; the finish date determines its recap
period. Books below the threshold or without runtime need review. Explicit
Finished, Abandoned, or Did not read choices override automatic completion and can
be reset. Automatic results recalculate when metadata or imported evidence changes.
Replays are included in the total; each audiobook URI counts once, so separate
re-reads of the same Spotify edition are not currently distinguished. Playback
speed and incomplete history can affect the comparison. Playback IPs, device
details, and location are discarded.

The importer has been checked against a real audio export containing audiobook
activity. Synthetic fixtures mirror its `spotify:show:` book URIs,
`spotify:episode:` chapter URIs, and nullable chapter titles without copying
private records. See [fixtures/spotify/README.md](fixtures/spotify/README.md).

## Recaps

Open **Recap** and choose a year or quarter, theme and card. Save each card as a
1080 × 1920 PNG, or share it through your device's share sheet. Browsers without
file sharing download the image instead. Everything is rendered on-device.

Paper entries with finish dates count automatically. In **Confirm Libby reads**,
mark loans Finished or Abandoned and enter the actual date, or choose Did not read
for books you never started. Did not read marks the loan reviewed without requiring
reading dates or adding to finished or abandoned totals. Return dates are only
suggestions; automatic loan estimates never enter a recap. Start dates are optional.
Confirmations survive backup/restore and are removed when their import is undone.
Re-reading a book counts again. Mixed-format confirmed Reads count once overall
and in each format, so format percentages can add up to more than 100%.

Cards include totals, formats/services, time, genres, top authors, discoveries, Libby borrowing,
highlights and available covers (paginated). Recap automatically looks up missing book
details in Open Library, by ISBN/edition first and then an unambiguous title/author
match. Existing covers and manually entered page counts are preserved. Metadata
is saved locally and checked at most weekly; **Refresh covers & book details**
retries immediately. **Review missing book details** lists the specific missing
fields. Its match search tries saved ISBNs first, and you can enter a corrected
ISBN-10 or ISBN-13 to look up the exact edition. Title search is available when an
ISBN is unknown or absent from Open Library. An exact match can still lack optional
metadata. Once you choose a match (or click **Keep this match**), the book leaves
the review list and stays editable under **Matched books**, including after
backup/restore. Genre priority is the read's recorded genres, then its imported
records, then the book's saved genres. Only when none is recorded do we map Open
Library subjects into recap genres, including hierarchical tags such as Fiction /
Fantasy / Epic. Catalogue subjects are stored separately, and custom recorded
genres are retained even when absent from the genre mapping.

Exact edition page counts are preferred; work-level page medians are labelled as
estimates. Audio hours prefer a read's recorded listening minutes, then the sum of
its imported listening sessions. When neither is available, the imported audiobook
runtime (if supplied) or catalogue runtime estimates the hours for finished books.
Libby audiobooks fetch runtime directly from the public OverDrive catalogue using
the imported title ID, preferring the OverDrive Listen format. This also backfills
previously confirmed reads without re-importing. Source runtimes take priority over
Open Library estimates; manual runtimes and recorded listening minutes are preserved.
Only the title ID is sent, with no account credentials or loan history. Results are
saved locally; refresh book details to retry unavailable titles. Unknown or zero
audio hours are omitted from recap cards.
This applies to Libby and all other importers; zero recorded minutes is a known
value, not missing data. Estimates are labelled on time cards. Open Library
only has runtimes for some audio editions. Without an exact edition, a work-level
runtime is used only if the returned audio runtimes agree and the edition list is
complete. Missing metadata is never inferred from loan duration. Full cross-format
merging remains phase 2 work. Genre mapping is editable in
`app/src/recap/genres.json`.

Fastest finish compares elapsed time from start to finish across paper, ebook,
audio, and mixed-format finished reads. Spotify uses its first and last imported
listening timestamps unless reviewed dates override them. Libby audiobooks use
the matching loan’s borrow date when no start date was entered. Entered dates
always win; ebook and paper starts are not inferred from borrowing. Borrowing
alone never confirms completion. Same-day audiobook finishes with less than
30 recorded listening minutes are excluded from Fastest finish; exactly 30
minutes qualifies. Same day means the same UTC calendar date. Missing listening
time is not treated as zero, and a catalogue runtime is not actual listening
time. This cutoff only affects Fastest finish, not confirmed book totals.
Matching start and finish timestamps show **Same day** rather than an exact
reading duration. Finish dates determine the recap period.

Top authors rank by finished reads in the selected period, with each coauthor
credited once per read. Discoveries shows unique authors, authors first read,
unique recap genres, and genres first read. First appearances are compared with
all earlier finished reads on this device, including earlier quarters in the same
year. Abandoned and unread entries do not establish a discovery. Missing authors
and uncategorised genres are excluded. Author names and custom genres are matched
without case or spacing differences; no author aliases are guessed. Counts reflect
the available imported history, rather than a claim about lifetime reading.

Libby cover URLs from imported JSON or CSV records take priority over Open Library
art, including for previously confirmed reads. The Open Library image is fetched
only if no usable imported cover is available. Images are cached when a recap is
opened online and reused offline. Confirmed image 404s trigger a lookup for another cover on the matched
work or edition. Missing URLs are remembered so they are not retried every visit;
temporary network errors do not discard covers. ISBNs without catalogue artwork
are not used to invent cover URLs. Books without available art appear in
**Review missing book details**. Three themes are available;
see [themes/README.md](themes/README.md) to add another.

Recaps play as a sequence of portrait story cards, with a full-screen viewer,
segmented progress, tap or swipe navigation, keyboard arrows, and optional
playback. Playback starts only when selected and stops at the final card. Each
card can be shared or downloaded as a 1080×1920 image. The sequence builds toward
the finished-book count and ends with a compact, shareable summary.

Only positive, available metrics appear. Missing listening time, pages, authors,
or genres do not create empty cards; zero discoveries and unused formats are
hidden. A period with no finished books shows an empty state instead of a story.
Cover collages use only cover images in an adaptive, edge-to-edge layout, with
no captions or headings. Small collections get larger covers; denser collections
use more rows or columns. Each page fills its canvas without empty cells, choosing
an arrangement close to portrait cover proportions. Collections above 56 covers
are split evenly across pages so the final page isn't nearly empty. Images fill
their cells and may be cropped at the edges. Missing artwork is
omitted, while every finished read still counts in your totals. Repeated reads
keep their repeated covers.

The final summary includes **books started**: finished and abandoned reads in the
selected period, plus in-progress reads with a recorded start date in that period.
Each reading record counts once, including rereads. Undated progress stays out of
dated recaps. This total also includes unreviewed manual start dates and Spotify
listening activity with known start dates; an unconfirmed loan or purchase alone
doesn't establish a start.

Summary cards show up to eight available stats beneath the finished-book total.
The two-column grid shrinks to fit up to four rows. Books started, listening time,
pages, unique authors and unique genres appear first, followed by in-progress
books, optional abandoned books and distinct discovery counts. New-author and
new-genre cards are omitted when they repeat their corresponding unique totals.
Missing or zero stats don't reserve a slot. **Show abandoned count** also controls
the abandoned summary card.

The busiest-month card celebrates the month you finished the most books with a
playful quip, followed by your top three months and their finished-book counts.
It uses the selected year or quarter, shows fewer months when that's all you've
recorded, and acknowledges tied winners. Equal counts are ordered by calendar
month. Purchase dates, unfinished books and abandoned reads don't enter the ranking.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Adding an importer or a card theme should be a
one-afternoon job.

## Licence

[MIT](LICENSE)

