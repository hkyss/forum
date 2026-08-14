"use client";

import { adminClient, twoFactorClient } from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";

/**
 * Клиентская половина Better Auth. baseURL не задаётся: форум и его API живут на
 * одном origin, поэтому относительный путь верен и в dev, и за любым прокси.
 */
export const authClient = createAuthClient({
  plugins: [
    twoFactorClient({
      onTwoFactorRedirect: () => {
        window.location.href = "/two-factor";
      }
    }),
    adminClient()
  ]
});

export const { signIn, signUp, signOut, useSession, twoFactor } = authClient;
