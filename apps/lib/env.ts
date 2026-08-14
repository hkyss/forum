import { z } from "zod";

/**
 * Единственное место, где читается process.env. Всё остальное приложение берёт
 * значения отсюда — и падает на старте, а не в момент первого письма.
 */
const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),

  DATABASE_URL: z.string().min(1, "DATABASE_URL обязателен"),

  APP_URL: z.string().url().default("http://localhost:3000"),
  BETTER_AUTH_SECRET: z.string().min(16, "BETTER_AUTH_SECRET должен быть не короче 16 символов"),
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
  MAIL_FROM_NAME: z.string().default("Форум"),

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
    throw new Error(`Некорректное окружение:\n${details}`);
  }
  return parsed.data;
}

let cached: Env | undefined;

export function env(): Env {
  cached ??= load();
  return cached;
}

/** Публичный адрес форума без завершающего слэша. */
export function appUrl(): string {
  return env().APP_URL.replace(/\/$/, "");
}

export function isProduction(): boolean {
  return env().NODE_ENV === "production";
}

/** Push-канал существует только если админ сгенерировал ключи VAPID. */
export function pushEnabled(): boolean {
  const { VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY } = env();
  return Boolean(VAPID_PUBLIC_KEY && VAPID_PRIVATE_KEY);
}
