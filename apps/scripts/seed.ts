/**
 * Наполняет пустой форум тем, без чего его нельзя посмотреть: админом,
 * несколькими участниками, деревом категорий, тегами и живыми обсуждениями.
 *
 * Скрипт идемпотентен — повторный запуск ничего не дублирует, поэтому его
 * безопасно звать при каждом подъёме окружения.
 */
import { eq, sql } from "drizzle-orm";
import { auth } from "../lib/auth";
import { db, sql as rawSql } from "../lib/db";
import { badge, category, post, subscription, tag, topic, topicTag, user } from "../lib/db/schema";
import { env } from "../lib/env";
import { firstImageOf, renderMarkdown } from "../lib/markdown";
import { tagSlug, uniqueTopicSlug } from "../lib/forum/slug";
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
    name: "Администратор",
    role: "admin",
    bio: "Держит форум на плаву."
  },
  {
    email: "moderator@example.com",
    password: "moderator123",
    username: "mod",
    name: "Марина Ветрова",
    role: "moderator",
    bio: "Слежу за порядком в разделах."
  },
  {
    email: "ivan@example.com",
    password: "member12345",
    username: "ivan",
    name: "Иван Петров",
    role: "member"
  },
  {
    email: "olga@example.com",
    password: "member12345",
    username: "olga",
    name: "Ольга Крылова",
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

  if (!created) throw new Error(`не удалось создать участника ${person.email}`);

  // Сид не гоняет письма: участники сразу подтверждены и снабжены ролью.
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
 * Обложки для галерейного раздела. Генерируются, а не скачиваются: сид обязан
 * работать без сети, а слой хранилища заодно проверяется на настоящем файле.
 * Ключ детерминированный, поэтому повторный запуск перезаписывает то же место.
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
    name: "Объявления",
    description: "Новости форума и важные изменения. Темы заводит администрация.",
    color: "#f59e0b",
    minRoleCreateTopic: "moderator"
  },
  {
    slug: "general",
    name: "Общий раздел",
    description: "Всё, что не подходит другим разделам.",
    color: "#2563eb",
    children: [
      {
        slug: "introductions",
        name: "Знакомство",
        description: "Расскажите о себе новым соседям по форуму.",
        color: "#22c55e"
      },
      {
        slug: "offtopic",
        name: "Флудилка",
        description: "Разговоры обо всём подряд.",
        color: "#a855f7"
      }
    ]
  },
  {
    slug: "help",
    name: "Помощь",
    description: "Вопросы и ответы. У темы может появиться отмеченное решение.",
    color: "#06b6d4",
    mode: "qa"
  },
  {
    slug: "identify",
    name: "Определите по фото",
    description: "Показываете снимок — сообщество отвечает. Галерея и вопрос-ответ сразу.",
    color: "#a855f7",
    mode: "qa",
    view: "gallery"
  },
  {
    slug: "staff",
    name: "Модераторская",
    description: "Закрытый раздел для команды форума.",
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
    title: "Форум открыт — читайте правила",
    authorIndex: 0,
    tags: ["правила"],
    body: `Добро пожаловать. Несколько договорённостей, чтобы всем было хорошо:

1. Уважайте собеседника — спорить можно, переходить на личности нельзя.
2. Ищите перед тем, как спрашивать: возможно, ответ уже есть.
3. Оформляйте код блоками — так его можно прочитать.

\`\`\`ts
const forum = "работает";
console.log(forum);
\`\`\`

Хорошего общения.`,
    replies: [
      { authorIndex: 2, body: "Спасибо, правила понятные. Начинаю читать разделы." },
      {
        authorIndex: 3,
        body: "А **флудилка** правда без модерации? Или там те же правила?"
      }
    ]
  },
  {
    categorySlug: "introductions",
    title: "Всем привет, я Ольга",
    authorIndex: 3,
    tags: ["знакомство"],
    body: `Пишу бэкенды седьмой год, последние два — на TypeScript.

Пришла сюда за нормальными обсуждениями без бесконечной ленты. Если кому-то нужен совет по Postgres — обращайтесь, люблю этот вопрос.`,
    replies: [
      { authorIndex: 2, body: "Привет! Как раз собирался спросить про индексы 🙂" },
      { authorIndex: 1, body: "Добро пожаловать, @olga. Заглядывайте в раздел помощи." }
    ]
  },
  {
    categorySlug: "help",
    title: "Как ускорить запрос со списком тем?",
    authorIndex: 2,
    tags: ["postgres", "производительность"],
    body: `Есть таблица тем на два миллиона строк. Запрос списка с сортировкой по последней активности стал медленным:

\`\`\`sql
select * from topics
where category_id = $1 and state = 'visible'
order by is_pinned desc, bumped_at desc
limit 25;
\`\`\`

\`EXPLAIN\` показывает последовательное чтение. Что смотреть в первую очередь?`,
    replies: [
      {
        authorIndex: 3,
        body: `Составной индекс ровно под этот порядок:

\`\`\`sql
create index on topics (category_id, state, is_pinned desc, bumped_at desc);
\`\`\`

Порядок колонок в индексе должен совпадать с порядком в \`ORDER BY\`, иначе Postgres всё равно пойдёт сортировать.`
      },
      { authorIndex: 2, body: "Помогло, спасибо! Стало 4 мс вместо 900." }
    ]
  },
  {
    categorySlug: "offtopic",
    title: "Какими форумами вы пользовались раньше?",
    authorIndex: 3,
    body: "Интересно, кто откуда пришёл. Я много лет сидела на phpBB, потом на Discourse.",
    replies: [{ authorIndex: 2, body: "vBulletin в нулевых, до сих пор скучаю по подписям." }]
  }
];

async function ensureTopic(seed: SeedTopic, userIds: string[]) {
  const [categoryRow] = await db
    .select({ id: category.id })
    .from(category)
    .where(eq(category.slug, seed.categorySlug))
    .limit(1);

  if (!categoryRow) throw new Error(`нет категории ${seed.categorySlug}`);

  const [existing] = await db
    .select({ id: topic.id })
    .from(topic)
    .where(eq(topic.title, seed.title))
    .limit(1);

  if (existing) return;

  const authorId = userIds[seed.authorIndex];
  const rendered = await renderMarkdown(seed.body);
  const slug = await uniqueTopicSlug(seed.title);
  const postsCount = seed.replies.length + 1;

  const [topicRow] = await db
    .insert(topic)
    .values({
      categoryId: categoryRow.id,
      authorId,
      title: seed.title,
      slug,
      postsCount,
      // Сид пишет темы напрямую, минуя createTopic, поэтому обложку
      // приходится вычислять здесь тем же способом.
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
    name: "Первое слово",
    description: "Опубликовал первое сообщение на форуме.",
    rule: { metric: "posts", threshold: 1 }
  },
  {
    slug: "conversationalist",
    name: "Собеседник",
    description: "Сто сообщений в обсуждениях.",
    rule: { metric: "posts", threshold: 100 }
  },
  {
    slug: "problem-solver",
    name: "Решала",
    description: "Ответ отмечен решением.",
    rule: { metric: "solutions", threshold: 1 }
  },
  {
    slug: "trusted",
    name: "Проверенный",
    description: "Репутация выше пятидесяти.",
    rule: { metric: "reputation", threshold: 50 }
  }
];

async function main() {
  console.log("Сид: участники…");
  const userIds: string[] = [];
  for (const person of PEOPLE) {
    userIds.push(await ensureUser(person));
  }

  console.log("Сид: категории…");
  let position = 0;
  for (const node of CATEGORIES) {
    await ensureCategory(node, null, position);
    position += 1;
  }

  console.log("Сид: бейджи…");
  for (const item of BADGES) {
    await db.insert(badge).values(item).onConflictDoNothing({ target: badge.slug });
  }

  console.log("Сид: обсуждения…");
  for (const seed of TOPICS) {
    await ensureTopic(seed, userIds);
  }

  console.log("Сид: галерейный раздел…");
  const covers = await Promise.all([
    ensureCoverImage("identify-1", [124, 152, 196]),
    ensureCoverImage("identify-2", [176, 141, 108]),
    ensureCoverImage("identify-3", [122, 168, 132])
  ]);

  const galleryTopics: SeedTopic[] = [
    {
      categorySlug: "identify",
      title: "Что за деталь от старого станка?",
      authorIndex: 2,
      tags: ["железо"],
      body: `Нашёл в гараже, никто не опознал.\n\n![Деталь](${covers[0]})\n\nЛатунь, резьба дюймовая.`,
      replies: [{ authorIndex: 3, body: "Похоже на масляную маслёнку от токарного." }]
    },
    {
      categorySlug: "identify",
      title: "Опознайте растение с балкона",
      authorIndex: 3,
      body: `Досталось с квартирой, поливаю наугад.\n\n![Растение](${covers[2]})`,
      replies: [{ authorIndex: 2, body: "Замиокулькас. Поливать реже, чем кажется." }]
    },
    {
      categorySlug: "identify",
      title: "Чей это шрифт на вывеске?",
      authorIndex: 0,
      body: `Вывеска семидесятых, хочу повторить.\n\n![Вывеска](${covers[1]})`,
      replies: []
    }
  ];

  for (const seed of galleryTopics) {
    await ensureTopic(seed, userIds);
  }

  console.log("Сид: пересчёт счётчиков…");
  await recountCategories();

  console.log("Готово.");
  await rawSql.end();
  process.exit(0);
}

/** Счётчики категорий проще пересчитать целиком, чем вести по ходу сида. */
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
