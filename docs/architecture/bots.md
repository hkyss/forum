# The bot vocabulary, v1

A bot is a trigger, a set of conditions and a set of actions, all drawn from the closed
vocabulary below — see [ADR 0008](../adr/0008-bots-are-rules-not-agents.md) for why bots are
rules rather than agents, and [ADR 0009](../adr/0009-no-floor-beneath-the-bots.md) for why
every check the forum has ends up in this list.

This file is a catalogue, not a decision record. Adding an entry costs a line of code and a
line of message catalogue; nothing here is expensive to change one's mind about. The wording
of every entry lives in `apps/messages/`, and a bot's own name and its explanation to an
author are data rather than catalogue strings.

## Triggers

| Trigger | Runs | Raised by |
| --- | --- | --- |
| A post's text is saved | Synchronously, inside the write path | Publishing a post, or editing one |
| A post is published | In the worker | A post that made it through |
| A report is filed | In the worker | A member only — a bot's own report is not a trigger |

A topic is not a separate trigger: its first post is a post, and "this is a topic's first post"
is an ordinary condition. Which timing a bot gets is decided by its trigger and never by a
setting.

"A post is published" means a post that actually reached the forum. One held for review has not
been published, and it is not sent round the bots when a moderator later lets it through: a bot
undoing what a person has just decided is not a rule, it is an argument.

Under that trigger "this is an edit" reads the post's own edit count, since there is no save in
progress to ask about.

## Conditions

Every condition a bot carries must hold at once. There is no OR, no negation and no nesting —
two rules that differ mean two bots.

### Content

| Condition | Parameters |
| --- | --- |
| Contains any of the words | a list of substrings, case-insensitive |
| Matches the regular expression | one pattern — the sharp tool of the set |
| Body is shorter than | a number of characters |
| Body is longer than | a number of characters |
| Has more links than | a number |
| Has more attachments than | a number — see below |
| Title contains any of the words | a list of substrings |
| Title is shorter than | a number of characters |
| Title is longer than | a number of characters |

A title condition simply fails to hold on a post that has no title.

Attachments are linked to a post after the post itself is written, so under the saving trigger
the count is always zero and the condition never holds. It earns its keep under the worker
triggers, where the post already exists.

### Author

| Condition | Parameters |
| --- | --- |
| Role is one of | member, moderator, admin |
| Is trusted | yes / no |
| Reputation is below | a number |
| Post count is below | a number |
| Has been here fewer days than | a number of days |

### Placement

| Condition | Parameters |
| --- | --- |
| Category is one of | a list of categories |
| Topic carries any of the tags | a list of tags |
| This is a topic's first post | — |
| This is an edit, not a first save | — |

Where a bot has power is expressed here and nowhere else: a bot confined to two categories is
a bot with a category condition. There is no separate notion of a bot owning a section.

### Rate

| Condition | Parameters |
| --- | --- |
| More publishing attempts within the window than | a number |

The condition reads the counter and never advances it. Advancing is unconditional bookkeeping
in the write path, once per attempt, so that several bots asking about the rate cannot spend
the same window several times over. The length of the window belongs to the forum, not to the
bot — one counter key, one window.

Attempts, not published posts: a member who has been refused ten times has spent ten, which is
what keeps someone from hunting for a wording that gets through.

### Report

Available only under the "a report is filed" trigger.

| Condition | Parameters |
| --- | --- |
| Reason is one of | spam, abuse, off-topic, illegal, other |
| More reports on this target than | a number — open ones, this one included |

A report about a post carries that post with it, so the content, author and placement
conditions can be asked about it too: "three complaints about a newcomer's post" is one bot. A
report about a member carries no post, and every one of those conditions is unanswerable — the
bot stays quiet rather than guessing.

## Actions

### Verdicts

Only under "a post's text is saved", because only there is anything still being decided.

| Action | Parameters |
| --- | --- |
| Refuse | — |
| Send for review | — |

What a refusal says is a property of the bot rather than of the action: an admin's own text if
there is one, otherwise the catalogue key a pre-installed bot shipped with, otherwise a generic
translated wording. That is how the checks that became bots kept refusing in the reader's own
language.

Verdicts from several bots collapse into the strictest one. Refusing an edit leaves the post's
previous text in place.

### The rest

| Action | Audit name | Available under |
| --- | --- | --- |
| Hide the post | `post.hide` | the two worker triggers |
| Lock the topic | `topic.lock` | the two worker triggers |
| Move the topic to a category | `topic.move` | the two worker triggers |
| Raise a report | — | every trigger |

Every one of these is something a moderator can already do, and a bot's action leaves the same
audit entry under the same name, differing only in the column it points at. Re-tagging a topic
is deliberately absent: no moderator can do it either, and giving it to a bot first would put
the machine ahead of the person.

Telling somebody is not among them. A moderator moving a topic notifies its author; a bot
moving one does not, because notifying is not in this list. Adding it would mean adding an
action, not quietly widening one of these.

## The pre-installed bots

The checks that used to live in `screenContent()` and in the forum settings arrive as bots, on
and configured as they were:

| Bot | Condition | Verdict |
| --- | --- | --- |
| Post rate | more attempts within the window than *n* | refuse |
| Links from new members | has more links than 0, is trusted: no | refuse |
| Newcomer review | is trusted: no | send for review |
| Post too short | body is shorter than *n* | refuse |
| Post too long | body is longer than *n* | refuse |
| Title too short | title is shorter than 3 | refuse |
| Title too long | title is longer than *n* | refuse |
| Banned words | contains any of the words | refuse |
| Words for review | contains any of the words | send for review, and raise a report |
| Banned words: *pattern* | matches the regular expression | one bot per pattern |

Seven entries where there used to be four settings, plus whatever the stop-word table held,
because conditions only combine with AND: a minimum and a maximum can never hold at once, so
each end is its own bot. Half the list is dull validation, and that is the visible price of
keeping no check outside it.

A bot whose setting said "off" arrives switched off rather than missing — the list is meant to
be the whole truth, including the parts not in force.

"Newcomer review" is not named after the setting it replaces. `premoderateFirstPost` reads as
though it were about first posts, but the code it replaces sent *every* post by an untrusted
member for review. The bot keeps the behaviour and drops the misleading name.

Migration splits `banned_words` by its `is_regex` flag: substrings gather into one bot's word
list per verdict, and each regular expression becomes a bot of its own, so one bad pattern can
be switched off without taking the word list with it. The table itself is left in place, unread
— dropping it is a separate cleanup.
