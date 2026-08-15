/**
 * Fills an empty forum with what it cannot be looked at without: an admin, a few members, a
 * tree of categories, tags and live discussions.
 *
 * The script is idempotent — running it again duplicates nothing, so it is safe to call every
 * time the environment comes up.
 */
import { eq, sql } from "drizzle-orm";
import { auth } from "../lib/auth";
import { db, sql as rawSql } from "../lib/db";
import { badge, category, post, subscription, tag, topic, topicTag, user } from "../lib/db/schema";
import { env } from "../lib/env";
import { firstImageOf, renderMarkdown } from "../lib/markdown";
import { tagSlug, topicHash } from "../lib/forum/slug";
import { storage, urlFor } from "../lib/storage";

type SeedUser = {
  email: string;
  password: string;
  username: string;
  name: string;
  role: "admin" | "moderator" | "member";
  bio?: string;
};

const PEOPLE: SeedUser[] = [
  {
    email: env().FORUM_ADMIN_EMAIL ?? "admin@example.com",
    password: env().FORUM_ADMIN_PASSWORD ?? "changeme123",
    username: "admin",
    name: "Administrator",
    role: "admin",
    bio: "Keeps the forum afloat."
  },
  {
    email: "moderator@example.com",
    password: "moderator123",
    username: "mod",
    name: "Marina Vetrova",
    role: "moderator",
    bio: "Keeps order in the sections."
  },
  {
    email: "ivan@example.com",
    password: "member12345",
    username: "ivan",
    name: "Ivan Petrov",
    role: "member"
  },
  {
    email: "olga@example.com",
    password: "member12345",
    username: "olga",
    name: "Olga Krylova",
    role: "member"
  }
];

async function ensureUser(person: SeedUser): Promise<string> {
  const [existing] = await db
    .select({ id: user.id })
    .from(user)
    .where(eq(user.email, person.email))
    .limit(1);

  if (existing) return existing.id;

  await auth.api.signUpEmail({
    body: {
      email: person.email,
      password: person.password,
      name: person.name,
      username: person.username
    }
  });

  const [created] = await db
    .select({ id: user.id })
    .from(user)
    .where(eq(user.email, person.email))
    .limit(1);

  if (!created) throw new Error(`could not create the member ${person.email}`);

  // The seed sends no mail: members arrive confirmed and with a role already.
  await db
    .update(user)
    .set({
      emailVerified: true,
      role: person.role,
      isTrusted: true,
      bio: person.bio ?? null
    })
    .where(eq(user.id, created.id));

  return created.id;
}

/**
 * Covers for the gallery section. Generated rather than downloaded: the seed has to work
 * without a network, and the storage layer gets exercised on a real file into the bargain. The
 * key is deterministic, so a repeat run overwrites the same place.
 */
async function ensureCoverImage(name: string, rgb: [number, number, number]): Promise<string> {
  const sharp = (await import("sharp")).default;

  const body = await sharp({
    create: {
      width: 800,
      height: 600,
      channels: 3,
      background: { r: rgb[0], g: rgb[1], b: rgb[2] }
    }
  })
    .png()
    .toBuffer();

  const key = `attachment/seed/${name}.png`;
  await storage().put(key, body, "image/png");
  return urlFor(key);
}

type SeedCategory = {
  slug: string;
  name: string;
  description: string;
  color: string;
  mode?: "discussion" | "qa";
  view?: "list" | "gallery";
  minRoleRead?: "guest" | "member" | "moderator" | "admin";
  minRoleCreateTopic?: "guest" | "member" | "moderator" | "admin";
  children?: SeedCategory[];
};

const CATEGORIES: SeedCategory[] = [
  {
    slug: "announcements",
    name: "Announcements",
    description: "Forum news and important changes. Topics are started by the staff.",
    color: "#f59e0b",
    minRoleCreateTopic: "moderator"
  },
  {
    slug: "general",
    name: "General",
    description: "Everything that does not fit the other sections.",
    color: "#2563eb",
    children: [
      {
        slug: "introductions",
        name: "Introductions",
        description: "Tell your new neighbours here about yourself.",
        color: "#22c55e"
      },
      {
        slug: "offtopic",
        name: "Off-topic",
        description: "Conversations about anything at all.",
        color: "#a855f7"
      }
    ]
  },
  {
    slug: "help",
    name: "Help",
    description: "Questions and answers. A topic may gain a marked solution.",
    color: "#06b6d4",
    mode: "qa"
  },
  {
    slug: "identify",
    name: "Identify from a photo",
    description:
      "You show a picture, the community answers. A gallery and question-and-answer at once.",
    color: "#a855f7",
    mode: "qa",
    view: "gallery"
  },
  {
    slug: "staff",
    name: "Staff room",
    description: "A closed section for the forum team.",
    color: "#ef4444",
    minRoleRead: "moderator",
    minRoleCreateTopic: "moderator"
  }
];

async function ensureCategory(node: SeedCategory, parentId: string | null, position: number) {
  const [existing] = await db
    .select({ id: category.id })
    .from(category)
    .where(eq(category.slug, node.slug))
    .limit(1);

  const id =
    existing?.id ??
    (
      await db
        .insert(category)
        .values({
          parentId,
          slug: node.slug,
          name: node.name,
          description: node.description,
          color: node.color,
          position,
          mode: node.mode ?? "discussion",
          view: node.view ?? "list",
          minRoleRead: node.minRoleRead ?? "guest",
          minRoleCreateTopic: node.minRoleCreateTopic ?? "member",
          minRoleReply: node.minRoleRead ?? "member"
        })
        .returning({ id: category.id })
    )[0].id;

  let childPosition = 0;
  for (const child of node.children ?? []) {
    await ensureCategory(child, id, childPosition);
    childPosition += 1;
  }

  return id;
}

type SeedTopic = {
  categorySlug: string;
  title: string;
  authorIndex: number;
  body: string;
  tags?: string[];
  replies: { authorIndex: number; body: string }[];
};

const TOPICS: SeedTopic[] = [
  {
    categorySlug: "announcements",
    title: "The forum is open — please read the rules",
    authorIndex: 0,
    tags: ["rules"],
    body: `Welcome. A few agreements so that everyone has a good time here:

1. Respect the person you are talking to — argue all you like, but not with them personally.
2. Search before you ask: the answer may already be here.
3. Put code in blocks — that way it can be read.

\`\`\`ts
const forum = "works";
console.log(forum);
\`\`\`

Enjoy the conversation.`,
    replies: [
      { authorIndex: 2, body: "Thanks, the rules are clear. Off to read the sections." },
      {
        authorIndex: 3,
        body: "Is **off-topic** really unmoderated? Or do the same rules apply?"
      }
    ]
  },
  {
    categorySlug: "introductions",
    title: "Hello everyone, I am Olga",
    authorIndex: 3,
    tags: ["intro"],
    body: `Seventh year writing backends, the last two in TypeScript.

I came here for proper discussions without an endless feed. If anyone needs advice on Postgres, do ask — I love that subject.`,
    replies: [
      { authorIndex: 2, body: "Hello! I was about to ask about indexes 🙂" },
      { authorIndex: 1, body: "Welcome, @olga. Do look into the help section." }
    ]
  },
  {
    categorySlug: "help",
    title: "How do I speed up the topic list query?",
    authorIndex: 2,
    tags: ["postgres", "performance"],
    body: `There is a topics table with two million rows. Listing them sorted by last activity has become slow:

\`\`\`sql
select * from topics
where category_id = $1 and state = 'visible'
order by is_pinned desc, bumped_at desc
limit 25;
\`\`\`

\`EXPLAIN\` shows a sequential scan. What should I look at first?`,
    replies: [
      {
        authorIndex: 3,
        body: `A composite index shaped for exactly this order:

\`\`\`sql
create index on topics (category_id, state, is_pinned desc, bumped_at desc);
\`\`\`

The column order in the index has to match the order in \`ORDER BY\`, or Postgres will go and sort anyway.`
      },
      { authorIndex: 2, body: "That did it, thank you! 4 ms instead of 900." }
    ]
  },
  {
    categorySlug: "offtopic",
    title: "Which forums did you use before?",
    authorIndex: 3,
    body: "Curious where everyone came from. I spent years on phpBB, then on Discourse.",
    replies: [{ authorIndex: 2, body: "vBulletin in the noughties — I still miss the signatures." }]
  }
];

async function ensureTopic(seed: SeedTopic, userIds: string[]) {
  const [categoryRow] = await db
    .select({ id: category.id })
    .from(category)
    .where(eq(category.slug, seed.categorySlug))
    .limit(1);

  if (!categoryRow) throw new Error(`no category ${seed.categorySlug}`);

  const [existing] = await db
    .select({ id: topic.id })
    .from(topic)
    .where(eq(topic.title, seed.title))
    .limit(1);

  if (existing) return;

  const authorId = userIds[seed.authorIndex];
  const rendered = await renderMarkdown(seed.body);
  const id = crypto.randomUUID();
  const slug = topicHash(id);
  const postsCount = seed.replies.length + 1;

  const [topicRow] = await db
    .insert(topic)
    .values({
      id,
      categoryId: categoryRow.id,
      authorId,
      title: seed.title,
      slug,
      postsCount,
      // The seed writes topics directly, bypassing createTopic, so the cover has to be worked
      // out here the same way.
      coverUrl: firstImageOf(seed.body),
      lastPosterId: userIds[seed.replies.at(-1)?.authorIndex ?? seed.authorIndex]
    })
    .returning({ id: topic.id });

  await db.insert(post).values({
    topicId: topicRow.id,
    authorId,
    position: 1,
    bodyMarkdown: seed.body,
    bodyHtml: rendered.html
  });

  let position = 1;
  for (const reply of seed.replies) {
    position += 1;
    const renderedReply = await renderMarkdown(reply.body);
    await db.insert(post).values({
      topicId: topicRow.id,
      authorId: userIds[reply.authorIndex],
      position,
      bodyMarkdown: reply.body,
      bodyHtml: renderedReply.html
    });
  }

  for (const label of seed.tags ?? []) {
    const slugified = tagSlug(label);
    await db
      .insert(tag)
      .values({ slug: slugified, name: label })
      .onConflictDoNothing({ target: tag.slug });

    const [tagRow] = await db
      .select({ id: tag.id })
      .from(tag)
      .where(eq(tag.slug, slugified))
      .limit(1);

    if (tagRow) {
      await db
        .insert(topicTag)
        .values({ topicId: topicRow.id, tagId: tagRow.id })
        .onConflictDoNothing();
      await db
        .update(tag)
        .set({ topicsCount: sql`${tag.topicsCount} + 1` })
        .where(eq(tag.id, tagRow.id));
    }
  }

  await db
    .insert(subscription)
    .values({ userId: authorId, targetType: "topic", targetId: topicRow.id, level: "watching" })
    .onConflictDoNothing();
}

const BADGES = [
  {
    slug: "first-post",
    name: "First word",
    description: "Published their first post on the forum.",
    rule: { metric: "posts", threshold: 1 }
  },
  {
    slug: "conversationalist",
    name: "Conversationalist",
    description: "A hundred posts in discussions.",
    rule: { metric: "posts", threshold: 100 }
  },
  {
    slug: "problem-solver",
    name: "Problem solver",
    description: "Had a reply marked as the solution.",
    rule: { metric: "solutions", threshold: 1 }
  },
  {
    slug: "trusted",
    name: "Trusted",
    description: "Reputation above fifty.",
    rule: { metric: "reputation", threshold: 50 }
  }
];

async function main() {
  console.log("Seed: members…");
  const userIds: string[] = [];
  for (const person of PEOPLE) {
    userIds.push(await ensureUser(person));
  }

  console.log("Seed: categories…");
  let position = 0;
  for (const node of CATEGORIES) {
    await ensureCategory(node, null, position);
    position += 1;
  }

  console.log("Seed: badges…");
  for (const item of BADGES) {
    await db.insert(badge).values(item).onConflictDoNothing({ target: badge.slug });
  }

  console.log("Seed: discussions…");
  for (const seed of TOPICS) {
    await ensureTopic(seed, userIds);
  }

  console.log("Seed: gallery section…");
  const covers = await Promise.all([
    ensureCoverImage("identify-1", [124, 152, 196]),
    ensureCoverImage("identify-2", [176, 141, 108]),
    ensureCoverImage("identify-3", [122, 168, 132])
  ]);

  const galleryTopics: SeedTopic[] = [
    {
      categorySlug: "identify",
      title: "What is this part from an old lathe?",
      authorIndex: 2,
      tags: ["hardware"],
      body: `Found it in the garage, nobody could identify it.\n\n![Part](${covers[0]})\n\nBrass, imperial thread.`,
      replies: [{ authorIndex: 3, body: "Looks like an oiler off a lathe." }]
    },
    {
      categorySlug: "identify",
      title: "Identify this plant from my balcony",
      authorIndex: 3,
      body: `Came with the flat, I water it at random.\n\n![Plant](${covers[2]})`,
      replies: [{ authorIndex: 2, body: "A ZZ plant. Water it less often than you think." }]
    },
    {
      categorySlug: "identify",
      title: "Whose typeface is on this sign?",
      authorIndex: 0,
      body: `A sign from the seventies — I want to redraw it.\n\n![Sign](${covers[1]})`,
      replies: []
    }
  ];

  for (const seed of galleryTopics) {
    await ensureTopic(seed, userIds);
  }

  console.log("Seed: recomputing counters…");
  await recountCategories();

  console.log("Done.");
  await rawSql.end();
  process.exit(0);
}

/** Category counters are simpler to recompute wholesale than to maintain as the seed runs. */
async function recountCategories() {
  await db.execute(sql`
    update categories c set
      topics_count = coalesce(t.topics, 0),
      posts_count = coalesce(t.posts, 0),
      last_post_at = t.last_post_at
    from (
      select category_id,
             count(*) as topics,
             sum(posts_count) as posts,
             max(last_post_at) as last_post_at
      from topics
      where state = 'visible'
      group by category_id
    ) t
    where t.category_id = c.id
  `);
}

main().catch(async (error) => {
  console.error(error);
  await rawSql.end();
  process.exit(1);
});
