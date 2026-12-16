import { BASE_PATH } from "./portal";
import { portalCookies } from "./portal-cookies";
import { cache } from "react";
import NextAuth from "next-auth";
import Google from "next-auth/providers/google";
import { PrismaAdapter } from "@auth/prisma-adapter";
import { isAdminEmail } from "@/lib/allowlist";
import { googleSignIn } from "./google-sign-in";
import { prisma } from "@/lib/db";

/**
 * Auth.js v5 configuration: Google OAuth sign-in.
 *
 * Invite-only: Google proves who someone is, and the signIn callback
 * below decides whether they're allowed in (an admin email, or a
 * couple an admin has invited). Sessions live in the database (D1), so
 * the one-click demo logins in lib/demo-login.ts can mint them too.
 *
 * Google reads AUTH_GOOGLE_ID / AUTH_GOOGLE_SECRET from the environment.
 * The ID is a Worker var; the secret is set with `wrangler secret put`.
 */

// The portal's own User columns, so the session carries them typed.
declare module "next-auth" {
  interface User {
    role?: string;
    firstName?: string | null;
  }
}

const nextAuth = NextAuth({
  basePath: `${BASE_PATH}/api/auth`,
  cookies: portalCookies(),
  adapter: PrismaAdapter(prisma),
  session: { strategy: "database" },
  // Behind Cloudflare's proxy on a custom domain, trust the Host header.
  trustHost: true,
  pages: {
    signIn: "/client-portal/sign-in",
    error: "/client-portal/sign-in",
  },
  // Always show Google's account chooser; otherwise Google silently reuses a
  // signed-in, already-consented account and the click looks like no OAuth at all.
  // allowDangerousEmailAccountLinking: inviteMember creates the User row before
  // the couple's first Google sign-in, so Google must attach to that row.
  // Safe ONLY while every configured provider verifies email ownership (Google does).
  providers: [
    Google({
      allowDangerousEmailAccountLinking: true,
      authorization: { params: { prompt: "select_account" } },
    }),
  ],
  callbacks: {
    // The invite-only rule lives in lib/allowlist.ts.
    // Account linking by email is on, so only a Google-verified address may sign in.
    signIn: async ({ user, profile }) => googleSignIn(user.email, profile?.email_verified === true),
    async session({ session, user }) {
      // Surface our extended fields to the client session.
      if (session.user) {
        session.user.id = user.id;
        session.user.role = user.role;
        session.user.firstName = user.firstName;
      }
      return session;
    },
  },
  events: {
    /**
     * Auto-promote admins on user creation. The user row is created
     * by Auth.js's Prisma adapter before the session is established,
     * so we just need to patch its role.
     */
    async createUser({ user }) {
      if (isAdminEmail(user.email)) {
        await prisma.user.update({
          where: { id: user.id },
          data: { role: "ADMIN" },
        });
        console.log(`[auth] Promoted ${user.email} → ADMIN on first sign-in`);
      }
    },
  },
});

export const { handlers, signIn, signOut } = nextAuth;

/**
 * The session for this request. Cached per request: the portal layout, the
 * planning layout, and each page all ask, and each uncached call is a D1
 * session lookup on the critical path of every navigation.
 */
export const auth = cache(() => nextAuth.auth());
