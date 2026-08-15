# Two axes on a category: mode and view

A category is described by two independent fields. **Mode** (discussion / question-and-answer)
decides whether a topic gains a solution. **View** (list / gallery) decides how the category
shows its topics. There is no single list of "kinds of section".

## Alternatives considered

- **One list of modes** (`discussion`, `qa`, `gallery`, `gallery_qa`, …). Rejected: all four
  combinations are meaningful — an "identify this plant from a photo" section is a gallery and
  a question-and-answer section at the same time — so the list would have to be kept as the
  cartesian product of the axes, and doubled every time a new axis appeared.
- **A mode plus a set of flags** (`grid_view`, `requires_attachment`). Rejected: those are the
  same settings toggles the engine turned down in favour of properties on a category. Flags do
  not form a closed set and grow one at a time, until they become the very panel of switches
  that was avoided.

## Consequences

- A forum is mixed by construction rather than by configuration: a gaming community keeps a
  gallery of screenshots, question-and-answer for bugs and ordinary discussions without a
  single global switch. This is how one engine serves communities of any kind.
- There are exactly four combinations and all of them make sense — no forbidden pairs need
  checking.
- A third axis (wiki editing, say) is added as a field, not by rewriting a list.
- The second axis could not be called a "feed view": in this project's language "feed" belongs
  to the posts inside a topic. Hence the pair "mode" and "view" — see `CONTEXT.md`.
