# Colour comes back to the engine, as three liveries

The engine ships three liveries — `plain`, `gaming` and `business` — and an admin picks one in
the forum settings. A livery is a set of custom properties and nothing else: palette,
typefaces, density, shape, ornament, motion. It changes what a screen looks like and never
what is on it. This supersedes ADR 0006 in part: the engine's accent now carries colour, and
the colours of a category, a tag and a badge become slots in the livery's palette rather than
free-form values.

## Alternatives considered

- **Liveries that touch everything but colour** — typography, density and shape only, leaving
  ADR 0006 intact. Rejected: a community that plays games reads a dark, saturated interface as
  the baseline, and a greyscale forum in a different typeface does not register as a different
  forum at all.
- **Colour in the ground only** — background, surfaces and borders belong to the livery, while
  the accent stays achromatic and the community keeps the only colour that is figure rather
  than ground. This answers ADR 0006 without contradicting it, and it was the closest thing to
  a way of keeping both. Rejected: it also keeps 0006's greyness, and three liveries that
  differ only in the shade behind the text are three liveries nobody switches between.
- **A colour the admin picks freely.** Rejected for ADR 0006's original reason, which has not
  weakened: every component would have to be checked against an arbitrary value in six
  combinations, and that work lands on an admin who never asked for it.
- **A liveries table an admin can extend.** Rejected for the same reason. Checking six palettes
  for contrast is work the engine does once; a table makes it work that is never done.
- **A livery may rearrange the page.** Rejected: it turns a livery from a set of values into a
  branch inside every template, and a third livery would make every future feature three
  features. The constraint is what keeps liveries cheap.
- **Every reader picks their own livery.** Rejected: a livery is the community's face. A forum
  where each reader sees a different one has no face, and its admin cannot say what their forum
  looks like. The reader keeps the theme, which is about their eyes rather than the forum's
  character.

## Consequences

- A category, a tag and a badge no longer hold a hex but one of eight colour slots. Values that
  already exist migrate to the nearest slot by distance in oklch, so a running forum keeps
  roughly the colours it had.
- That migration incidentally settles an older contradiction: ADR 0006 promised category colour
  would be "a limited palette checked for contrast", while the code took any `#rrggbb`. Now it
  is what was promised.
- Links may carry colour, so 0006's accessibility guarantee has to be paid for somewhere else.
  Inside a post the underline is not negotiable — there, colour would be the only thing marking
  a link. Outside a post a link is identified by its position, and a livery may drop the
  underline in the header, the menus and the topic rows.
- Six palettes instead of two. A test over the stylesheet holds every pair at 4.5:1, because six
  palettes are more than anyone re-checks by hand after the third change.
- A livery reaches the browser as `data-livery` on `<html>`, written by the server. None of it
  is client state, so there is no bootstrap script and no flash — unlike the theme, which is the
  reader's own and therefore has to be.
- Settings are held in memory for a minute per process, so for up to a minute after a switch
  some readers are still served the previous livery. A livery is not a permission; that is
  acceptable.
- A letter takes the livery's accent and nothing further. Mail clients invert dark backgrounds
  on their own, and a near-black letter is a wager on someone else's renderer.
- Every typeface a livery names must carry a full Cyrillic set, as all three present ones do.
  This rules out much of what a narrow display grotesque would otherwise offer.
- A fourth livery is a change to the code, deliberately. The engine offers a choice among
  characters it has drawn, not a workshop for making them.
