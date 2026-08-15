-- The checks that used to live in screenContent() and in the forum settings become bots, on
-- and configured exactly as they were, so the forum behaves the day after this migration the
-- way it did the day before. See ADR 0009: nothing stays outside the bot list.
--
-- Names arrive in English, like the rest of the seeded data; an admin renames them in place.
-- A refusal keeps its catalogue key, so it still reaches a reader in their own language.

DO $$
DECLARE
  v_posts_per_hour int := coalesce((select value #>> '{}' from forum_settings where key = 'postsPerHour')::int, 20);
  v_min_post int := coalesce((select value #>> '{}' from forum_settings where key = 'minPostLength')::int, 2);
  v_max_post int := coalesce((select value #>> '{}' from forum_settings where key = 'maxPostLength')::int, 32000);
  v_max_title int := coalesce((select value #>> '{}' from forum_settings where key = 'maxTopicTitleLength')::int, 180);
  v_block_links boolean := coalesce((select value #>> '{}' from forum_settings where key = 'blockLinksForNewMembers')::boolean, true);
  v_premoderate boolean := coalesce((select value #>> '{}' from forum_settings where key = 'premoderateFirstPost')::boolean, true);
  v_bot uuid;
  v_words text[];
  v_row record;
BEGIN
  IF EXISTS (SELECT 1 FROM bots) THEN
    RETURN;
  END IF;

  -- Publishing rate. The threshold is the bot's; the window stays the forum's.
  INSERT INTO bots (name, trigger, mode, is_preinstalled, explanation_key)
  VALUES ('Post rate', 'post_saving', 'active', true, 'tooManyPosts')
  RETURNING id INTO v_bot;
  INSERT INTO bot_conditions (bot_id, kind, number_value) VALUES (v_bot, 'rate.attemptsAbove', v_posts_per_hour);
  INSERT INTO bot_actions (bot_id, kind) VALUES (v_bot, 'verdict.refuse');

  -- Links from new members. Switched off rather than absent when the setting said so: the list
  -- of bots is meant to be the whole truth, including the parts that are not in force.
  INSERT INTO bots (name, trigger, mode, is_preinstalled, explanation_key)
  VALUES ('Links from new members', 'post_saving', (CASE WHEN v_block_links THEN 'active' ELSE 'off' END)::bot_mode, true, 'noLinksForNewMembers')
  RETURNING id INTO v_bot;
  INSERT INTO bot_conditions (bot_id, kind, number_value) VALUES (v_bot, 'content.moreLinksThan', 0);
  INSERT INTO bot_conditions (bot_id, kind, flag_value) VALUES (v_bot, 'author.trusted', false);
  INSERT INTO bot_actions (bot_id, kind) VALUES (v_bot, 'verdict.refuse');

  -- Pre-moderation of newcomers. The setting is called premoderateFirstPost, but the code it
  -- replaces sent every post by an untrusted member for review, not only the first one. The bot
  -- keeps the behaviour and drops the misleading name.
  INSERT INTO bots (name, trigger, mode, is_preinstalled)
  VALUES ('Newcomer review', 'post_saving', (CASE WHEN v_premoderate THEN 'active' ELSE 'off' END)::bot_mode, true)
  RETURNING id INTO v_bot;
  INSERT INTO bot_conditions (bot_id, kind, flag_value) VALUES (v_bot, 'author.trusted', false);
  INSERT INTO bot_actions (bot_id, kind) VALUES (v_bot, 'verdict.review');

  -- Length. A minimum and a maximum can never hold at once, so each end is its own bot.
  INSERT INTO bots (name, trigger, mode, is_preinstalled, explanation_key)
  VALUES ('Post too short', 'post_saving', 'active', true, 'postTooShort')
  RETURNING id INTO v_bot;
  INSERT INTO bot_conditions (bot_id, kind, number_value) VALUES (v_bot, 'content.shorterThan', v_min_post);
  INSERT INTO bot_actions (bot_id, kind) VALUES (v_bot, 'verdict.refuse');

  INSERT INTO bots (name, trigger, mode, is_preinstalled, explanation_key)
  VALUES ('Post too long', 'post_saving', 'active', true, 'postTooLong')
  RETURNING id INTO v_bot;
  INSERT INTO bot_conditions (bot_id, kind, number_value) VALUES (v_bot, 'content.longerThan', v_max_post);
  INSERT INTO bot_actions (bot_id, kind) VALUES (v_bot, 'verdict.refuse');

  -- The title floor was a bare 3 in the code rather than a setting; it becomes a bot all the same.
  INSERT INTO bots (name, trigger, mode, is_preinstalled, explanation_key)
  VALUES ('Title too short', 'post_saving', 'active', true, 'titleTooShort')
  RETURNING id INTO v_bot;
  INSERT INTO bot_conditions (bot_id, kind, number_value) VALUES (v_bot, 'title.shorterThan', 3);
  INSERT INTO bot_actions (bot_id, kind) VALUES (v_bot, 'verdict.refuse');

  INSERT INTO bots (name, trigger, mode, is_preinstalled, explanation_key)
  VALUES ('Title too long', 'post_saving', 'active', true, 'titleTooLong')
  RETURNING id INTO v_bot;
  INSERT INTO bot_conditions (bot_id, kind, number_value) VALUES (v_bot, 'title.longerThan', v_max_title);
  INSERT INTO bot_actions (bot_id, kind) VALUES (v_bot, 'verdict.refuse');

  -- Stop words. Substrings gather into one bot per verdict; a regular expression is a bot of
  -- its own, because one bad pattern should be switchable without taking the word list with it.
  SELECT array_agg(pattern) INTO v_words FROM banned_words WHERE is_regex = false AND action = 'block';
  IF v_words IS NOT NULL THEN
    INSERT INTO bots (name, trigger, mode, is_preinstalled, explanation_key)
    VALUES ('Banned words', 'post_saving', 'active', true, 'forbiddenWords')
    RETURNING id INTO v_bot;
    INSERT INTO bot_conditions (bot_id, kind, text_values) VALUES (v_bot, 'content.words', v_words);
    INSERT INTO bot_actions (bot_id, kind) VALUES (v_bot, 'verdict.refuse');
  END IF;

  SELECT array_agg(pattern) INTO v_words FROM banned_words WHERE is_regex = false AND action = 'flag';
  IF v_words IS NOT NULL THEN
    INSERT INTO bots (name, trigger, mode, is_preinstalled)
    VALUES ('Words for review', 'post_saving', 'active', true)
    RETURNING id INTO v_bot;
    INSERT INTO bot_conditions (bot_id, kind, text_values) VALUES (v_bot, 'content.words', v_words);
    INSERT INTO bot_actions (bot_id, kind) VALUES (v_bot, 'verdict.review');
    -- What the flagship case was always meant to be: the post leaves the feed and the moderator
    -- gets told why.
    INSERT INTO bot_actions (bot_id, kind, reason, position) VALUES (v_bot, 'report.raise', 'other', 1);
  END IF;

  FOR v_row IN SELECT pattern, action FROM banned_words WHERE is_regex = true LOOP
    INSERT INTO bots (name, trigger, mode, is_preinstalled, explanation_key)
    VALUES (
      'Banned words: ' || left(v_row.pattern, 40),
      'post_saving',
      'active',
      true,
      CASE WHEN v_row.action = 'block' THEN 'forbiddenWords' ELSE NULL END
    )
    RETURNING id INTO v_bot;
    INSERT INTO bot_conditions (bot_id, kind, text_values) VALUES (v_bot, 'content.regex', ARRAY[v_row.pattern]);
    INSERT INTO bot_actions (bot_id, kind)
    VALUES (v_bot, CASE WHEN v_row.action = 'block' THEN 'verdict.refuse' ELSE 'verdict.review' END);

    IF v_row.action <> 'block' THEN
      INSERT INTO bot_actions (bot_id, kind, reason, position) VALUES (v_bot, 'report.raise', 'other', 1);
    END IF;
  END LOOP;
END $$;
