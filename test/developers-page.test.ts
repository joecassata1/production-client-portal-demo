import { expect, it, vi } from "vitest";
import DevelopersPage from "@/app/(app)/developers/page";

vi.mock("@/lib/session", () => ({
  getSessionActor: async () => ({ kind: "user", userId: "client", role: "COUPLE" }),
}));

it("redirects a couple opening Developers directly to home before loading projects", async () => {
  await expect(DevelopersPage()).rejects.toMatchObject({ digest: "NEXT_REDIRECT;replace;/;307;" });
});
