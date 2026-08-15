import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError } from "better-auth/api";
import { admin, twoFactor } from "better-auth/plugins";
import { db } from "../db";
import * as schema from "../db/schema";
import { appUrl, env } from "../env";
import { claimInvite, recordRedemption } from "../invites";
import { sendLetter } from "../mail";
import { getSettings } from "../settings";
import { normalizeUsername, uniqueUsername } from "./username";

/** Self-registration. An admin creates a member by a different route. */
const SIGN_UP_PATH = "/sign-up/email";

/**
 * The invite code travels in the same request as the rest of the form but never lands in a
 * column on the member: Better Auth keeps only the declared fields from the body.
 */
function inviteCodeOf(context: { body?: unknown } | null): string {
  const body = context?.body as { inviteCode?: unknown } | undefined;
  return typeof body?.inviteCode === "string" ? body.inviteCode : "";
}

/** What the applicant said about themselves when registration is by approval. */
function joinNoteOf(context: { body?: unknown } | null): string | null {
  const body = context?.body as { note?: unknown } | undefined;
  const note = typeof body?.note === "string" ? body.note.trim().slice(0, 1000) : "";
  return note || null;
}

/**
 * Better Auth configuration. Roles and bans are run by its admin plugin, so the
 * role/banned/banExpires columns on the users table belong to it rather than to the forum.
 *
 * Sign-in is by email and password plus TOTP only: there are deliberately no external
 * providers, because the forum has to work without a single third-party key.
 */
export const auth = betterAuth({
  appName: "Forum",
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
        kind: "password_reset",
        to: user.email,
        subject: "Password recovery",
        body:
          "Someone asked to change the password for your account.\n\n" +
          "If that was not you, simply do not open the link — the password stays as it is.",
        action: { label: "Set a new password", url },
        footnote: "The link is valid for one hour."
      });
    }
  },

  emailVerification: {
    sendOnSignUp: true,
    autoSignInAfterVerification: true,
    sendVerificationEmail: async ({ user, url }) => {
      await sendLetter({
        kind: "verification",
        to: user.email,
        subject: "Confirm your email address",
        body:
          `Hello, ${user.name}.\n\n` +
          "To start posting on the forum, confirm that this address is yours.",
        action: { label: "Confirm the address", url },
        footnote: "If you did not register on this forum, this letter can be deleted."
      });
    }
  },

  user: {
    additionalFields: {
      username: { type: "string", required: true, input: true },
      locale: { type: "string", required: false, input: true, defaultValue: "en" },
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
         * The only point through which a member is created — including direct calls to
         * /sign-up/email that bypass our form. That is why the registration mode is checked
         * here rather than in a server action.
         */
        before: async (candidate, context) => {
          const settings = await getSettings();
          if (settings.registrationMode === "closed") {
            throw new APIError("FORBIDDEN", { message: "Registration on this forum is closed" });
          }

          // A code is asked for on self-registration only: a member an admin creates has
          // nobody to invite them — they are already invited.
          //
          // What goes out is the name of the refusal, not a finished sentence: the message
          // catalogue is out of reach here, and the sign-up form translates it itself.
          if (settings.registrationMode === "invite" && context?.path === SIGN_UP_PATH) {
            const claim = await claimInvite(inviteCodeOf(context), candidate.email);
            // Only the name travels: an APIError carries a string, and no refusal a code can
            // earn has values to word.
            if (!claim.ok) throw new APIError("BAD_REQUEST", { message: claim.error.key });
          }

          const requested = normalizeUsername(
            (candidate as { username?: string }).username ?? candidate.name ?? candidate.email
          );
          const username = await uniqueUsername(requested);

          return { data: { ...candidate, username } };
        },

        /**
         * A use of the code was already taken earlier, in before — otherwise two people on
         * the last remaining place would both get in. What is left here is recording who
         * actually arrived: before the member is inserted their id does not exist yet.
         */
        after: async (created, context) => {
          if (context?.path !== SIGN_UP_PATH) return;

          // Registration by approval: the member exists but waits, and the wait is a row of
          // its own rather than a column on them — a decision has an author and a date, and a
          // flag has neither. A member an admin creates by hand is nobody's applicant.
          if ((await getSettings()).registrationMode === "approval") {
            await db.insert(schema.membershipRequest).values({
              userId: created.id,
              note: joinNoteOf(context)
            });
          }

          const code = inviteCodeOf(context);
          if (!code) return;

          await recordRedemption(code, created.id);
        }
      }
    }
  },

  plugins: [
    twoFactor({
      issuer: "Forum",
      otpOptions: { period: 30 }
    }),
    admin({
      defaultRole: "member",
      adminRoles: ["admin"],
      bannedUserMessage: "Access to the forum is closed"
    })
  ]
});

export type Auth = typeof auth;
export type AuthSession = Awaited<ReturnType<typeof auth.api.getSession>>;
