# Categories with tags instead of a tree of boards

Content is sorted into categories no more than two levels deep, plus crosswise tags, and a
topic is a flat chronological feed of posts. A reply to a specific post exists as a quote with
a link, not as a node in a tree.

## Alternatives considered

- **A classic board tree (phpBB).** Unlimited nesting of forums, topics and subsections.
  Rejected: content drowns in the depth, and navigating it requires knowing the structure in
  advance. Tags solve the same problem crosswise and more cheaply.
- **Threaded replies (Reddit/HN).** Rejected: it breaks the forum's main scenario — "show me
  what is new since my last visit". In a tree, "new" is smeared across branches, pagination
  becomes non-trivial, and moderating a branch touches all of its descendants.

## Consequences

- A post's position in a topic is a monotonically increasing number, so "read up to N",
  pagination and permanent links to a post are all trivial.
- Category depth is limited to two levels on purpose: it lets access be decided without
  recursive queries.
- Parallel argument branches inside one topic are not supported — a
  [topic split](0004-two-axes-mode-and-view.md) by a moderator takes their place.
