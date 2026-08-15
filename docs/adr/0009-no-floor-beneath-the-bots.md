# No floor beneath the bots

Every check that stood between a member and a published post — stop words, the post rate,
links from new members, pre-moderation of a first post, the minimum and maximum length of a
body — becomes a [bot](0008-bots-are-rules-not-agents.md). They ship pre-installed and
switched on, and an admin may reconfigure, switch off or delete any of them. The forum keeps
no check of its own beneath them.

The point is that the list of bots is the whole truth. A forum whose owner reads that list
knows everything that can stop a post; a forum that kept two or three checks outside it would
answer "why was this rejected" with a shrug, and the owner would go looking in settings, in
the bot list, and eventually in the source. One installation serves one community, and its
owner is the one who bears the consequences of the rules — including the consequence of
having removed one.

Consuming a rate-limit window is not part of this. The counter is advanced unconditionally by
the write path, once per published post, and a bot's condition only reads it. Otherwise three
bots that each ask about the posting rate would spend the same window three times over, and
the answer would depend on how many bots happened to be installed.

## Alternatives considered

- **A floor of non-removable checks** — length validation outside the bot system, pre-installed
  bots that can be switched off but not deleted. Rejected: it is the safer arrangement, and it
  reintroduces exactly the invisible rule the bot list exists to abolish. An owner who has
  turned everything off and still cannot publish an empty post has been lied to.
- **Only stop words become a bot**, the rest staying settings. Rejected: it draws the line by
  the nature of the check — condition-and-action versus validation versus policy — which is a
  distinction the implementer can see and the admin cannot. Two places to configure what
  blocks a post is one too many.

## Consequences

- A forum can be configured into accepting an empty post from anyone, as fast as they can be
  sent. That is reachable only by deliberately deleting bots, and it is the owner's call.
- The remaining ceiling on a body is technical, not editorial: the request-size limit of the
  HTTP layer. It is not a bot and not a forum setting, and it cannot be configured away from
  the admin panel.
- The `banned_words` rows migrate into a pre-installed bot; the table stops being a place
  anyone configures anything.
- Every pre-installed bot needs a name and an explanation, and they arrive from a migration in
  English. Renaming them into the community's own language is the admin's, since a bot's name
  is data rather than a catalogue string.
