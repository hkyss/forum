import { relations } from "drizzle-orm";
import {
  bigint,
  boolean,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex
} from "drizzle-orm/pg-core";
import { roleEnum } from "./enums";

/**
 * Таблицы, которыми владеет Better Auth. Имена свойств здесь обязаны совпадать с
 * именами его полей — адаптер ищет модель как `schema.user`, а поле как
 * `table[fieldName]`. Имя физической таблицы при этом произвольно.
 *
 * Колонки ниже разделены на два блока: то, что пишет Better Auth, и то, что
 * ведёт сам форум. У второго блока обязаны быть значения по умолчанию — Better
 * Auth вставляет строку участника, ничего о них не зная.
 */
export const user = pgTable(
  "users",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    email: text("email").notNull(),
    emailVerified: boolean("email_verified").notNull().default(false),
    image: text("image"),

    // Объявлены как additionalFields в конфигурации Better Auth.
    username: text("username").notNull(),
    locale: text("locale").notNull().default("ru"),
    timezone: text("timezone").notNull().default("UTC"),
    bio: text("bio"),
    website: text("website"),
    location: text("location"),

    // Плагин two-factor.
    twoFactorEnabled: boolean("two_factor_enabled").default(false),

    // Плагин admin.
    role: roleEnum("role").notNull().default("member"),
    banned: boolean("banned").default(false),
    banReason: text("ban_reason"),
    banExpires: timestamp("ban_expires", { withTimezone: true }),

    // Ведёт форум. Better Auth об этих колонках не знает.
    reputation: integer("reputation").notNull().default(0),
    topicsCount: integer("topics_count").notNull().default(0),
    postsCount: integer("posts_count").notNull().default(0),
    solutionsCount: integer("solutions_count").notNull().default(0),
    /** Пока не наступил — участник не может писать. Мут, в отличие от бана, пускает читать. */
    mutedUntil: timestamp("muted_until", { withTimezone: true }),
    /** Снят с премодерации: первый пост принят модератором либо порог активности пройден. */
    isTrusted: boolean("is_trusted").notNull().default(false),
    signature: text("signature"),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),

    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow()
  },
  (t) => [
    uniqueIndex("users_email_key").on(t.email),
    uniqueIndex("users_username_key").on(t.username),
    index("users_reputation_idx").on(t.reputation),
    index("users_last_seen_idx").on(t.lastSeenAt)
  ]
);

export const session = pgTable(
  "sessions",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    token: text("token").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    impersonatedBy: text("impersonated_by"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow()
  },
  (t) => [uniqueIndex("sessions_token_key").on(t.token), index("sessions_user_idx").on(t.userId)]
);

export const account = pgTable(
  "accounts",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: timestamp("access_token_expires_at", { withTimezone: true }),
    refreshTokenExpiresAt: timestamp("refresh_token_expires_at", { withTimezone: true }),
    scope: text("scope"),
    password: text("password"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow()
  },
  (t) => [index("accounts_user_idx").on(t.userId)]
);

export const verification = pgTable(
  "verifications",
  {
    id: text("id").primaryKey(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow()
  },
  (t) => [index("verifications_identifier_idx").on(t.identifier)]
);

/**
 * Плагинные таблицы Better Auth не получают createdAt/updatedAt автоматически —
 * у них ровно те поля, что объявил плагин.
 */
export const twoFactor = pgTable(
  "two_factors",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    secret: text("secret").notNull(),
    backupCodes: text("backup_codes").notNull(),
    verified: boolean("verified").default(true),
    failedVerificationCount: integer("failed_verification_count").default(0),
    lockedUntil: timestamp("locked_until", { withTimezone: true })
  },
  (t) => [index("two_factors_user_idx").on(t.userId), index("two_factors_secret_idx").on(t.secret)]
);

/** Better Auth пишет сюда, когда rateLimit.storage === "database". */
export const rateLimit = pgTable(
  "rate_limits",
  {
    id: text("id").primaryKey(),
    key: text("key").notNull(),
    count: integer("count").notNull(),
    /** Better Auth хранит здесь миллисекунды эпохи, а не дату. */
    lastRequest: bigint("last_request", { mode: "number" })
  },
  (t) => [uniqueIndex("rate_limits_key_key").on(t.key)]
);

export const userRelations = relations(user, ({ many }) => ({
  sessions: many(session),
  accounts: many(account)
}));

export const sessionRelations = relations(session, ({ one }) => ({
  user: one(user, { fields: [session.userId], references: [user.id] })
}));

export const accountRelations = relations(account, ({ one }) => ({
  user: one(user, { fields: [account.userId], references: [user.id] })
}));
