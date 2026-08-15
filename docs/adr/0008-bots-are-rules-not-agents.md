# Bots are rules the forum runs, not agents it hosts

A bot is a rule kept in the database and assembled by an admin out of a closed vocabulary: a
trigger, conditions that must all hold, and actions. It holds no account and no token, and
nothing outside the forum runs it. Four consequences of that shape are settled here, because
each of them is expensive to change later.

**A bot is not a member.** `Member` means a person, and the table behind it belongs to Better
Auth: a bot living there would need a synthetic mailbox, an account nobody may sign into, and
an exclusion in every query that counts people — the member list, reputation, badges, digests,
presence, member search. A bot is its own entity instead, and an audit entry points either at
a member or at a bot. When bots are later allowed to speak, authorship becomes "a member or a
bot" — a union the compiler checks, in place of exclusions nothing checks.

**When a bot runs follows from its trigger, not from a setting.** A trigger that fires while
content is being published runs inside the write path: the bot may refuse the post or send it
for review, and the post never appears in a feed or raises a notification. A trigger that
fires afterwards runs in the worker: the bot may take as long as it needs, but can only change
what already exists. An admin picks the trigger and the timing comes with it.

**Bots are deaf to one another.** Only people raise triggers; nothing a bot does is heard by
another bot. Depth is therefore always one and a loop cannot be built. A chain is expressed by
giving one bot both actions.

**A bot never sanctions a person.** It hides, refuses, tags, closes, moves and raises reports;
a warning, a mute and a ban stay with moderators and admins. A mistaken pattern then costs
hidden posts, which are recoverable, rather than entries in people's histories, which are not.
Adding a sanction to the action vocabulary later is purely additive, so nothing is lost by
withholding it now.

## Alternatives considered

- **A bot as a member with a flag.** Rejected: it buys authorship and mentions cheaply, and
  pays for them with silent exclusions across a dozen queries and with accounts that exist
  only to never be used.
- **A bot as an external agent with a token and an API**, in the manner of Discord or Telegram.
  Rejected: that is a different product — a public API, scopes, rate limits and versioning —
  and it earns nothing until third parties exist to write against it. One installation serves
  one community; its owner wants to change the rules, not to run a service.
- **An expression language** for conditions, with OR, negation and brackets. Rejected: it is a
  small programming language in an admin panel, and it brings a parser, a sandbox and error
  messages a non-programmer can act on. A closed vocabulary grows by a line of code and a line
  of catalogue.
- **Chains with a depth limit.** Rejected: the limit stops runaway loops but not confusion —
  one post can still fan out into a tree of actions, and "why did this happen" becomes an
  exercise in reading a log.
- **Ordering bots, first match wins.** Rejected: order would become part of the model, and
  dragging a bot up the list would silently change what every bot below it does. Instead every
  matching bot is evaluated, verdicts collapse to the strictest, and the rest apply.

## Consequences

- A bot's finding is a `Report`, not a third kind of thing. The moderator's queue keeps one
  lifecycle; "the bot's own list" is a filter over the source. A watching bot writes reports in
  a state that stays out of the queue.
- A spam flood at night is hidden post by post, but the spammer keeps writing until a human
  wakes up. That is the accepted cost of withholding sanctions.
- The existing pre-publication checks become bots themselves, and the forum keeps no check
  outside the bot list — see [ADR 0009](0009-no-floor-beneath-the-bots.md).
- A deleted bot retires rather than disappears, the way a revoked invite does: it leaves the
  list and stops firing, and a year of audit entries stays readable.
