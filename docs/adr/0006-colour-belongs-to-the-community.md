# Colour belongs to the community, not to the engine

_Superseded in part by [ADR 0010](0010-colour-comes-back-as-three-liveries.md): the engine now
ships three liveries and its accent carries colour. What stands is the refusal below it — no
colour an admin picks freely, and no accent outside the palettes the engine checks itself._

The interface is built on an achromatic scale. The only colour on screen is the colours an
admin gave their categories, plus three service states: solved, warning, error. The engine has
no brand colour, no themes and no configurable accent.

## Alternatives considered

- **An engine accent plus category colours.** Familiar and safe. Rejected: two sources of
  colour on one screen compete, and the engine's accent always wins — it is on the links and
  the buttons, meaning everywhere, while the community's colour is left as a dot beside a
  section name.
- **A configurable accent in the admin panel.** Rejected: it offers freedom nobody asked for
  and hands the admin work they are not obliged to do. On top of that every component would
  have to be checked against an arbitrary colour in both themes.

## Consequences

- Installations differ visually with no theming setting at all: a forum with six coloured
  sections and a forum with two look different by themselves. For an engine used to start
  communities of different kinds, that is the primary way they differ — and it needs no themes.
- Links are distinguished by an underline rather than by colour. Colour stops being the only
  carrier of meaning, which also settles the accessibility requirement.
- A category colour reaches prominent places in the interface, so choosing one in the admin
  panel is a limited palette checked for contrast in both light and dark, not a free-form
  value.
- The primary action becomes black in the light theme and white in the dark one. Two adjacent
  primary actions can no longer be told apart by colour — only by position, weight and order.
- Syntax highlighting gets no palette either. Code is separated by weight, slant and ink
  density, which survives both themes and never fights the category colours beside it.
