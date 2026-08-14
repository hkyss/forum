import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError } from "better-auth/api";
import { admin, twoFactor } from "better-auth/plugins";
import { db } from "../db";
import * as schema from "../db/schema";
import { appUrl, env } from "../env";
import { sendLetter } from "../mail";
import { getSettings } from "../settings";
import { normalizeUsername, uniqueUsername } from "./username";

/**
 * Конфигурация Better Auth. Роли и баны ведёт его admin-плагин, поэтому колонки
 * role/banned/banExpires в таблице users принадлежат ему, а не форуму.
 *
 * Вход только по паре почта-пароль плюс TOTP: внешних провайдеров нет намеренно,
 * форум обязан работать без единого стороннего ключа.
 */
export const auth = betterAuth({
  appName: "Форум",
  secret: env().BETTER_AUTH_SECRET,
  baseURL: env().BETTER_AUTH_URL ?? appUrl(),
  trustedOrigins: [appUrl()],

  database: drizzleAdapter(db, {
    provider: "pg",
    schema: {
      user: schema.user,
      session: schema.session,
      account: schema.account,
      verification: schema.verification,
      twoFactor: schema.twoFactor,
      rateLimit: schema.rateLimit
    }
  }),

  emailAndPassword: {
    enabled: true,
    requireEmailVerification: true,
    minPasswordLength: 8,
    sendResetPassword: async ({ user, url }) => {
      await sendLetter({
        to: user.email,
        subject: "Восстановление пароля",
        body:
          "Кто-то запросил смену пароля для вашей учётной записи.\n\n" +
          "Если это были не вы, просто не открывайте ссылку — пароль останется прежним.",
        action: { label: "Задать новый пароль", url },
        footnote: "Ссылка действует один час."
      });
    }
  },

  emailVerification: {
    sendOnSignUp: true,
    autoSignInAfterVerification: true,
    sendVerificationEmail: async ({ user, url }) => {
      await sendLetter({
        to: user.email,
        subject: "Подтвердите адрес почты",
        body:
          `Здравствуйте, ${user.name}.\n\n` +
          "Чтобы начать писать на форуме, подтвердите, что этот адрес ваш.",
        action: { label: "Подтвердить почту", url },
        footnote: "Если вы не регистрировались на форуме, письмо можно удалить."
      });
    }
  },

  user: {
    additionalFields: {
      username: { type: "string", required: true, input: true },
      locale: { type: "string", required: false, input: true, defaultValue: "ru" },
      timezone: { type: "string", required: false, input: true, defaultValue: "UTC" },
      bio: { type: "string", required: false, input: true },
      website: { type: "string", required: false, input: true },
      location: { type: "string", required: false, input: true }
    }
  },

  session: {
    expiresIn: 60 * 60 * 24 * 30,
    updateAge: 60 * 60 * 24,
    cookieCache: { enabled: true, maxAge: 60 * 5 }
  },

  rateLimit: {
    enabled: true,
    storage: "database",
    window: 60,
    max: 60
  },

  databaseHooks: {
    user: {
      create: {
        /**
         * Единственная точка, через которую заводится участник — включая прямые
         * обращения к /sign-up/email мимо нашей формы. Поэтому режим регистрации
         * проверяется здесь, а не в серверном экшене.
         */
        before: async (candidate) => {
          const settings = await getSettings();
          if (settings.registrationMode === "closed") {
            throw new APIError("FORBIDDEN", { message: "Регистрация на форуме закрыта" });
          }

          const requested = normalizeUsername(
            (candidate as { username?: string }).username ?? candidate.name ?? candidate.email
          );
          const username = await uniqueUsername(requested);

          return { data: { ...candidate, username } };
        }
      }
    }
  },

  plugins: [
    twoFactor({
      issuer: "Форум",
      otpOptions: { period: 30 }
    }),
    admin({
      defaultRole: "member",
      adminRoles: ["admin"],
      bannedUserMessage: "Доступ к форуму закрыт"
    })
  ]
});

export type Auth = typeof auth;
export type AuthSession = Awaited<ReturnType<typeof auth.api.getSession>>;
