# Fixed roles with per-category rights instead of an ACL matrix

Rights are expressed by four roles (Guest, Member, Moderator, Admin) plus a minimum role on
each category separately for reading, starting topics and replying. A moderator can be bound
to one category. There are no arbitrary groups with an allow/deny/never matrix.

## Alternatives considered

- **Global roles only.** Rejected: it gives neither private sections nor a moderator for a
  single category — and those are exactly what communities create sections for.
- **Groups with a full ACL matrix (XenForo, phpBB).** Maximum flexibility. Rejected: this is
  the most complex part of engines like these and the most frequent source of holes — a right
  leaks through inheritance or through a forgotten intersection of groups. Here the access
  check has to be simple enough to read in one sitting and keep in your head.

## Consequences

- An access decision comes from the viewer's role and three numbers on the category, with no
  walk over a graph of groups — which is why it is cheap to apply directly inside the SQL
  condition of a topic list.
- Scenarios like "this group can see it but not write, except for these two people" cannot be
  expressed. If that is ever needed, it will be a new ADR that supersedes this one.
