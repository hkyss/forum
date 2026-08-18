# Forum

A self-hosted forum engine: one installation serves one community. People read and hold
discussions sorted into categories and marked with tags; moderators keep order.

The engine speaks English by default and any other language through a message catalogue
(see [ADR 0007](docs/adr/0007-english-by-default-every-language-a-catalogue.md)). This
glossary is the canonical vocabulary — the names below are what things are called in the
code, in the schema and in conversation. Their Russian, German or Polish wording lives in
`apps/messages/`, where it can be revised without touching the model.

## Language

### Content

**Category**:
A section of the forum that topics live in. Never nested deeper than two levels.
_Avoid_: forum, board, subforum, channel

**Category mode**:
What happens to a topic inside the category: an ordinary discussion, or question-and-answer
where the topic gains a [[solution]]. Independent of [[category view]].
_Avoid_: category type, category format

**Category view**:
How a category shows its topics: as a list or as a gallery. Independent of
[[category mode]] — an "identify this from a photo" section is a gallery and a
question-and-answer section at the same time. The word "feed" will not do here: it is taken
by the posts inside a [[topic]].
_Avoid_: layout, feed view

**Tag**:
A crosswise label on a topic, independent of which category the topic is in.
_Avoid_: label, marker, keyword

**Topic**:
One discussion: a title and a chronological feed of posts inside one category.
_Avoid_: thread, subject

**Post**:
One message in a topic's feed. The first post is inseparable from the topic and carries what
the topic is about.
_Avoid_: message, comment, reply, entry

**Solution**:
The post marked as closing the topic's question. Exists only in categories whose
[[category mode]] is question-and-answer.
_Avoid_: best answer, accepted answer, correct answer

**Duplicate**:
A topic closed as a repeat of another, with a permanent link to the original. A moderator
closes it; the engine only warns an author about similar topics before they publish.
_Avoid_: copy, repost, crosspost

**Reaction**:
A member's emoji response to a post. No more than one reaction of each kind per member.
_Avoid_: like, vote, rating, upvote

**Poll**:
A vote attached to a topic by its author.
_Avoid_: survey, ballot

### People

**Member**:
A registered person with a profile, reputation and a history of posts.
_Avoid_: user, account

**Guest**:
An unauthenticated visitor. Can only read what is open to everyone.
_Avoid_: anonymous, unregistered

**Moderator**:
A member with the right to moderate — either across the whole forum or in one category.
_Avoid_: mod, staff

**Admin**:
A member with full access to forum settings, categories and people.
_Avoid_: superuser, owner, root

**Invite**:
A code that brings a new [[member]] onto a closed forum. Issued for a period and a number of
uses, and may be addressed — then only one mailbox may accept it. It can be revoked, but it
does not disappear: people may already have arrived through it.
_Avoid_: invitation code, access key, referral

**Reputation**:
The accumulated numeric expression of how useful a member has been to the community.
_Avoid_: karma, score, points

**Badge**:
An award granted to a member by the forum itself once its [[badge rule]] holds. Never given by
hand and never taken away by hand: what a badge says about a member is said by the forum. A
badge the forum stops awarding retires rather than disappears — everyone already holding it
keeps it.
_Avoid_: achievement, trophy, medal

**Badge rule**:
What a [[badge]] is granted for: one [[metric]] and the value it must reach. It reads a
member's accumulated history and never a single post — that is what tells it apart from a
[[condition]], which a [[bot]] places on what its [[trigger]] brought it. Changing a rule
re-decides who holds the badge; a metric that later falls takes nothing away.
_Avoid_: criterion, requirement, formula

**Metric**:
One countable fact about a member that a [[badge rule]] reads: posts published, reputation,
days on the forum. The list is closed — a badge may ask only for what the forum has already
agreed to count.
_Avoid_: counter, stat, measure

### Private exchange

**Conversation**:
A private exchange between two or more members, living outside the categories.
_Avoid_: chat, DM thread, inbox

**Private message**:
One message inside a conversation.
_Avoid_: DM, PM

**Ignore**:
A member's own decision not to receive conversations from another and not to see their
posts. Placed by the member, and in force only for them.
_Avoid_: block, blacklist, mute

### Attention and return

**Subscription**:
Consent to be notified about what is new in a particular topic, category or tag.
_Avoid_: watching, following, tracking

**Bookmark**:
A private marker on a topic or post for coming back to it. Raises no notifications.
_Avoid_: favourite, saved item, star

**Mention**:
A reference to a member inside the text of a post, which raises a notification for them.
_Avoid_: tag (the word "tag" belongs to topics), at-mention

**Draft**:
Unfinished text of a topic or post, visible only to its author and not present in the feed.
_Avoid_: autosave, unsent

**Presence**:
How many people are reading a topic right now — as a number, without names. Deliberately
anonymous: reading on a forum is private, and a named list would conflict with [[ignore]] and
with closed categories.
_Avoid_: online list, who is here, activity

**Visit**:
A day on which a member came to the forum. Kept as a count of days and nothing more: which day
it was, and what was read on it, is not recorded — so a visit says no more about reading than
[[presence]] already declines to say.
_Avoid_: session, login, hit

### Mail

**Letter**:
One piece of mail the forum writes to one address: confirmation of an address, password
recovery, an [[invite]], a notification, a private message or a digest. A letter is what the
forum decided to send, not what arrived — whether it left at all is its state.
_Avoid_: email (the word "email" belongs to an address), message, notification

**Email log**:
Every [[letter]] the forum decided to write, with what it was for, whom it was for and how it
ended. A letter stopped on the way out stays in the log: what was not sent is exactly what an
admin comes here to find. The text of a letter is not kept — a private message is no more the
admin panel's business for having been mailed.
_Avoid_: mail history, outbox, sent items

**Allowlist**:
The addresses the forum may write to. Empty means everyone, which is how a live forum runs; a
filled list belongs to a copy under development, where mail must reach the team and no one
else. Beside it stands one switch that stops mail altogether.
_Avoid_: whitelist, safelist, recipient filter

### Moderation

**Report**:
A member's or a [[bot]]'s signal about a violation in a post, topic or conversation, which
lands in the queue for review. A report raised by a bot that is only watching is kept, but
stays out of the queue.
_Avoid_: flag, abuse report

**Topic split**:
A moderator action: part of the posts move into a new topic. It stands in for the branches a
topic deliberately does not have.
_Avoid_: fork, break out

**Topic merge**:
A moderator action: every post of one topic flows into another in time order. The same
mechanism as a [[topic split]] with the sign reversed. A [[duplicate]] collapses the same way.
_Avoid_: combine, join

**Warning**:
A recorded remark to a member. It restricts no rights, but stays in their history.
_Avoid_: strike, caution

**Mute**:
Temporarily taking away a member's right to write while their reading access remains.
_Avoid_: read-only, silence

**Ban**:
Taking away a member's access to the forum, for a period or indefinitely. Placed by a
moderator or an admin, unlike [[ignore]], which a member places themselves.
_Avoid_: block, suspension

**Audit entry**:
An immutable record of an [[action]] taken by a moderator, an admin or a [[bot]]: who, what,
when, why.
_Avoid_: log, action history

### Automation

**Bot**:
A rule the forum runs on itself: on its [[trigger]], if every [[condition]] holds, it takes
its [[action]]s. Named by an admin, it belongs to the forum rather than to a person and is
never a [[member]]. A bot either acts, or watches without acting, or is off.
_Avoid_: automation, robot, filter, integration

**Trigger**:
What a [[bot]] listens for. A trigger that fires while content is being published lets a bot
refuse it; one that fires afterwards can only change what already exists. Nothing a bot does
is a trigger — only people raise them.
_Avoid_: event, hook, signal

**Condition**:
One requirement a [[bot]] places on what its [[trigger]] brought it. A bot acts only when all
of its conditions hold at once. Where a bot has power — one category or the whole forum — is
expressed as a condition and is nothing else.
_Avoid_: criterion, predicate, filter, rule

**Action**:
One thing done to the forum: hiding a post, tagging a topic, raising a [[report]]. An action
carries the same name whether a [[moderator]] or a [[bot]] takes it, and either way leaves an
[[audit entry]]. A [[warning]], a [[mute]] and a [[ban]] are actions no bot may take.
_Avoid_: effect, outcome, operation, command

### Appearance

**Livery**:
The visual character of one installation — its palette, its typefaces, its density, its shapes
and its ornament. An [[admin]] chooses one, and it is the same for everyone who reads the
forum. A livery is a set of values and never an arrangement of the page: every livery draws
the same screens (see [ADR 0010](docs/adr/0010-colour-comes-back-as-three-liveries.md)).
_Avoid_: skin, style, design, brand, theme — the word "theme" belongs to the light and dark
schemes

**Theme**:
A reader's choice between the light scheme and the dark one. It belongs to whoever is reading
— a [[member]] or a [[guest]] — and never to the forum. Every [[livery]] carries both schemes
and says which of them a reader who has chosen nothing is shown.
_Avoid_: colour scheme, dark mode, appearance

**Colour slot**:
One place in a [[livery]]'s palette that a [[category]], a [[tag]] or a [[badge]] may be given.
The community chooses the slot, the livery decides what colour that slot holds — so the
community's colours move with the livery instead of fighting it.
_Avoid_: colour, hex, swatch, palette entry
