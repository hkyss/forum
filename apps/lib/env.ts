import { z } from "zod";
import { DEFAULT_EMBEDDING_MODEL } from "./embeddings/config";

/**
 * The only place that reads process.env. Everything else takes its values from here, so a
 * misconfigured forum fails at boot rather than when the first mail goes out.
 */
const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),

  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),

  /**
   * Which Postgres dictionary stems forum text. Chosen at install time and applied by
   * `npm run db:migrate` — see ADR 0007, it cannot be a runtime setting.
   */
  FORUM_SEARCH_LANGUAGE: z.string().min(1).default("english"),

  /**
   * Where the semantic layer gets its vectors (ADR 0005). `local` runs a small multilingual
   * model in-process and needs no key; `remote` calls an OpenAI-compatible endpoint; `off`
   * turns similar topics, duplicate warnings and tag suggestions off entirely.
   */
  EMBEDDINGS_DRIVER: z.enum(["local", "remote", "off"]).default("local"),
  EMBEDDINGS_MODEL: z.string().min(1).default(DEFAULT_EMBEDDING_MODEL),
  EMBEDDINGS_ENDPOINT: z.string().optional(),
  EMBEDDINGS_API_KEY: z.string().optional(),
  /** Where model weights are kept. Under storage/ so a volume already covers them. */
  EMBEDDINGS_CACHE_DIR: z.string().default("./storage/models"),

  APP_URL: z.string().url().default("http://localhost:3000"),
  BETTER_AUTH_SECRET: z.string().min(16, "BETTER_AUTH_SECRET must be at least 16 characters"),
  BETTER_AUTH_URL: z.string().url().optional(),

  MAIL_HOST: z.string().default("localhost"),
  MAIL_PORT: z.coerce.number().int().positive().default(1025),
  MAIL_USERNAME: z.string().optional(),
  MAIL_PASSWORD: z.string().optional(),
  MAIL_SECURE: z
    .string()
    .optional()
    .transform((v) => v === "true"),
  MAIL_FROM_ADDRESS: z.string().default("forum@example.com"),
  MAIL_FROM_NAME: z.string().default("Forum"),

  STORAGE_DRIVER: z.enum(["local", "s3"]).default("local"),
  STORAGE_LOCAL_PATH: z.string().default("./storage/uploads"),
  STORAGE_PUBLIC_BASE_URL: z.string().optional(),

  S3_ENDPOINT: z.string().optional(),
  S3_REGION: z.string().default("us-east-1"),
  S3_BUCKET: z.string().optional(),
  S3_ACCESS_KEY: z.string().optional(),
  S3_SECRET_KEY: z.string().optional(),

  VAPID_PUBLIC_KEY: z.string().optional(),
  VAPID_PRIVATE_KEY: z.string().optional(),
  VAPID_SUBJECT: z.string().default("mailto:forum@example.com"),

  FORUM_ADMIN_EMAIL: z.string().email().optional(),
  FORUM_ADMIN_PASSWORD: z.string().optional()
});

export type Env = z.infer<typeof schema>;

function load(): Env {
  const parsed = schema.safeParse(process.env);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `  ${issue.path.join(".")}: ${issue.message}`)
      .join("\n");
    throw new Error(`Invalid environment:\n${details}`);
  }
  return parsed.data;
}

let cached: Env | undefined;

export function env(): Env {
  cached ??= load();
  return cached;
}

/** The forum's public address without a trailing slash. */
export function appUrl(): string {
  return env().APP_URL.replace(/\/$/, "");
}

export function isProduction(): boolean {
  return env().NODE_ENV === "production";
}

/** The push channel exists only once an admin has generated VAPID keys. */
export function pushEnabled(): boolean {
  const { VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY } = env();
  return Boolean(VAPID_PUBLIC_KEY && VAPID_PRIVATE_KEY);
}
