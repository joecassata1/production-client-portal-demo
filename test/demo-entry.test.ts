import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { googleSignIn } from "@/lib/google-sign-in";
import { prisma } from "@/lib/db";
import { DEMO_ACCOUNTS } from "@/lib/demo";
import { makeUser, setupTestDb, stampEnvironment } from "./db";

/** createDemoSession sets the session cookie through next/headers, which needs a live request. */
const jar = vi.hoisted(() => new Map<string, string>());
vi.mock("next/headers", () => ({ cookies: async () => ({ set: (name: string, value: string) => jar.set(name, value) }) }));

import { GET, POST } from "@/app/(auth)/demo-enter/route";

setupTestDb();

const URL_ = "https://joeycassata.com/client-portal/demo-enter";
const post = (ip = "203.0.113.7") => POST(new Request(URL_, { method: "POST", headers: { "cf-connecting-ip": ip } }));
const location = (r: Response) => new URL(r.headers.get("location")!).pathname + new URL(r.headers.get("location")!).search;

/** The public demo's way in. */
describe("demo entry", () => {
  const saved = { ...process.env };
  beforeEach(async () => {
    jar.clear();
    process.env.PORTAL_DEMO = "1";
    process.env.AUTH_URL = "https://joeycassata.com";
    process.env.ADMIN_EMAILS = "owner@example.com";
    await stampEnvironment("demo");
  });
  afterEach(() => {
    process.env = { ...saved };
  });

  it("keeps production invite-only and requires a verified address", async () => {
    process.env.PORTAL_DEMO = "0";
    expect(await googleSignIn("stranger@gmail.example", true)).toBe(false);
    expect(await googleSignIn("Owner@Example.com", true)).toBe(true);
    const invited = await makeUser("COUPLE");
    expect(await googleSignIn(invited.user.email, true)).toBe(true);
    expect(await googleSignIn(invited.user.email, false)).toBe(false);
    expect(await googleSignIn(null, true)).toBe(false);
    expect(await prisma.session.count()).toBe(0);
  });

  it("ends demo OAuth before registration and signs in only the sample client", async () => {
    const visitor = "visitor@example.com";
    expect(await googleSignIn(visitor, false)).toBe(false);
    expect(await prisma.session.count()).toBe(0);
    expect(await googleSignIn(visitor, true)).toBe("/client-portal");
    expect(await prisma.user.findUnique({ where: { email: visitor } })).toBeNull();
    expect(jar.size).toBe(1);
    expect(await prisma.account.count()).toBe(0);
    expect(await prisma.session.findMany({ include: { user: true } })).toMatchObject([
      { user: { email: DEMO_ACCOUNTS.client } },
    ]);
  });

  it("a GET does nothing: no reset, no session", async () => {
    const res = GET(new Request(URL_));
    expect([res.status, location(res)]).toEqual([303, "/client-portal/sign-in"]);
    expect(await prisma.project.count()).toBe(0);
    expect(await prisma.session.count()).toBe(0);
    expect(jar.size).toBe(0);
  });

  it("a POST with no prior session seeds the demo and signs in as the demo admin", async () => {
    const res = await post();
    expect([res.status, location(res)]).toEqual([303, "/client-portal"]); // 303: the browser follows with a GET

    expect(await prisma.project.count()).toBe(3);
    const [session] = await prisma.session.findMany({ include: { user: true } });
    expect(session.user).toMatchObject({ email: DEMO_ACCOUNTS.admin, role: "ADMIN" });
    expect(jar.get("__Secure-client-portal.session-token")).toBe(session.sessionToken);
  });

  it("does nothing when demo login is off", async () => {
    delete process.env.PORTAL_DEMO;
    const res = await post();
    expect([res.status, location(res)]).toEqual([303, "/client-portal/sign-in"]);
    expect(await prisma.project.count()).toBe(0);
    expect(await prisma.session.count()).toBe(0);
  });

  it("caps entries per network at 20 in 15 minutes", async () => {
    for (let i = 0; i < 20; i++) await post();
    expect(await prisma.session.count()).toBe(20);

    const res = await post();
    expect(location(res)).toBe("/client-portal/sign-in?error=TooMany");
    expect(await prisma.session.count()).toBe(20);
    expect(location(await post("203.0.113.8"))).toBe("/client-portal"); // another network is unaffected
  });
});
