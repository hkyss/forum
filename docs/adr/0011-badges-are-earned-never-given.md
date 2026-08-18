# Badges are earned, never given

A badge is granted by the forum itself, when the rule written on it holds, and by nothing else.
An admin composes the rule out of a closed vocabulary; no admin hands a badge to a person, and
none takes one back. Four consequences of that shape are settled here, because each of them is
expensive to change later.

**A badge rule is one metric and the value it must reach.** The metrics are a closed list, and
each of them is a fact about a member's accumulated history rather than about a single post.
That is what separates a badge from a bot, and why the two are not one engine: a bot is handed
a piece of content and asked a question about it, a badge is handed a person and asked a
question about their record. Joining them would need conditions that read member state and an
action that writes to a person's history — precisely what ADR 0008 keeps bots away from.

**Saving a rule re-decides who holds the badge.** A new badge is granted at once to everyone
who already qualifies: a member with five thousand posts should not be the only one on the
forum without "a hundred posts". An edited rule is recounted the same way, and whoever no
longer qualifies loses the badge. That is not a side effect but the point — with no hand able
to take a badge back, re-saving the rule is the only repair for a mistyped threshold. The form
therefore shows how many will gain it and how many will lose it before the button is pressed.

**A metric that falls takes nothing away.** Reputation, reactions received and topics read can
all go down, and none of them may cost a member an award they were given: nobody should lose a
badge because a reaction was removed from their year-old post, or because a topic they had read
was deleted. A badge is an event everywhere except at the moment its own rule changes.

**Awarding in bulk is silent.** The pass that follows a save grants without notifying anyone.
An admin finds the right threshold by saving it more than once, and a notification cannot be
recalled. Only a member who crosses a threshold while the forum runs is told.

## Alternatives considered

- **Awarding by hand beside the automatic kind**, which the schema already carried in a
  `badge_kind` column and an `awarded_by_id` reference that no interface ever wrote to.
  Rejected: it makes one word mean two things — the forum's judgement and an admin's gift — and
  a badge on a profile stops saying which it is. This does leave "helped move the forum"
  inexpressible, and that is the accepted cost: such a merit is answered by a post of thanks
  from a person, not by a medal from the machinery.
- **A badge as an action available to bots.** Rejected: it buys arbitrary conditions and pays
  with a bot that writes to people's records, and with a daily pass that fits nowhere in the
  trigger model — nothing publishes anything when a member's four hundredth day arrives.
- **Several conditions joined by AND**, or an expression language over them. Rejected: ADR 0008
  declined the language for bots for reasons that hold here unchanged, and one metric expresses
  what forums actually award. A second metric is additive if it is ever wanted.
- **A badge as a pure projection**, held exactly while its condition holds. The most honest
  model and the cruellest: an award that evaporates because somebody else deleted something is
  impossible to explain to the person who lost it.
- **A badge as a pure event**, with an edited rule touching only future awards. Rejected: it
  leaves a mistyped threshold in the database for ever, since no hand can undo it.
- **Deleting a badge outright.** Rejected: the row cascades into everyone holding it, so one
  button rewrites two hundred profiles and nothing can put them back. A badge retires the way a
  bot and a revoked invite do.

## Consequences

- `badge_kind` and `user_badges.awarded_by_id` are dropped. A badge found with no rule — one
  awarded by hand before this decision — retires on migration, and its holders keep it.
- Reading earns badges now, so the daily pass walks every member instead of the five hundred
  most recently seen. Its old filter kept to people who write, which excludes exactly the
  members the reading metrics are about.
- A visit is kept as a count of days and no per-day history. A badge for reading may say how
  much a member reads and never what they read — the same line the glossary draws around
  presence.
- A badge's award count is recomputed from its holders rather than incremented, because a
  recount can lower it.
- Retired badges keep a place on the public list under their own heading, so a member holding
  one can still find out what it was.
