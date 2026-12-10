# Recap themes

Cards are SVGs rendered locally to 1080 × 1920 PNGs. The initial themes are
`paper/theme.json` (Playful), `midnight/theme.json` (Ink), and
`ripple/theme.json` (Ripple).

Ripple takes inspiration from the supplied Duolingo year-in-review reference:
a blue-to-cyan sky, translucent elliptical layers, a central summary total,
and white mini-cards for positive summary and discovery stats. It uses Bookend's
existing Inter typography and doesn't include the reference's branding or mascot.
Other card types use a white content panel so text and covers remain readable.

To add a palette, copy a theme folder and change `id`, `name`, `background`, `surface`, `ink`,
`accent`, `muted` and `line`. Use hex colours with enough text contrast. Import
it and add it to `themes` in `app/src/recap/cards.ts`. Layout templates live in that
file and share XML escaping, wrapping and cover-collage pagination.

Set `backgroundStyle` to `ripple` to opt into the layered background and mini-card
layouts. `gradientTop`, `gradientMiddle`, `highlight` and `headerInk` customise that
treatment; the existing colour fields still control surfaces, stats and labels.
The original theme IDs and their flat backgrounds remain unchanged. Mini-cards omit
missing/zero facts and let an odd last tile span both columns. Summary tiles work
in all three palettes, with up to eight stats in two columns. Tiles and typography
shrink to fit additional rows while sparse summaries retain larger tiles.
Pages, listening time, unique authors and unique genres take priority over related
new-author and new-genre counts. A new count matching its unique total is omitted.
In-progress books and optionally abandoned books can also appear; the existing
**Show abandoned count** setting controls the abandoned tile. SVG gradients and
icons are embedded so preview and PNG export use the same artwork offline.

Ripple's embedded icons come from the existing `@radix-ui/react-icons` dependency.
Their MIT notice is retained in `ripple/RADIX-LICENSE.txt`.

Cover collage pages use only loaded cover images in an adaptive full-bleed layout,
with no headings, captions, margins, empty cells or rounded cells. Layouts choose
balanced horizontal or vertical strips to keep cells close to a 2:3 portrait
aspect ratio. Small collections get larger cells. Collections above 56 covers
are distributed evenly across pages rather than leaving a sparse last page.
Shared integer pixel boundaries avoid export seams. Images fill their cells,
cropping edges when needed. Missing artwork is omitted without changing reading
totals; repeated reads retain their repeated covers.

Check every available card type with long titles, sparse metadata, a large cover
wall, and both full-year and quarterly periods. Cards are assembled dynamically:
empty and zero metrics are omitted, and the summary includes only positive facts.
Verify previews, the mobile full-screen viewer, and exported images. Run
`npm test` and `npm run build`.
