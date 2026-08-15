-- Covers arrived with the gallery view, so a forum that was already running has none on
-- any of its topics. The first picture of the first post becomes the cover, by the same
-- rule the application applies when a topic is published.
--
-- Code blocks are cut out before the search: `![…](…)` inside triple backticks is an
-- example, not an image. Only the forum's own files and http(s) are taken, because the
-- value ends up in a src attribute.

UPDATE topics
SET cover_url = candidate.url
FROM (
  SELECT
    posts.topic_id,
    substring(
      regexp_replace(posts.body_markdown, '```[\s\S]*?```', ' ', 'g')
      FROM '!\[[^\]]*\]\(\s*(\/[^)\s]+|https?:\/\/[^)\s]+)'
    ) AS url
  FROM posts
  WHERE posts.position = 1
) AS candidate
WHERE candidate.topic_id = topics.id
  AND candidate.url IS NOT NULL
  AND topics.cover_url IS NULL;
