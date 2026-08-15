"use client";

import { adminClient, twoFactorClient } from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";

/**
 * The client half of Better Auth. No baseURL is set: the forum and its API live on one
 * origin, so a relative path is right both in dev and behind any proxy.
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
