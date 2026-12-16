import { describe, expect, it } from "vitest";
import { safeHref } from "@/app/(app)/_safe-href";

/** The notification bell follows only portal links, never one a message could point elsewhere. */
describe("the bell's link guard", () => {
  it("follows portal paths", () => {
    expect(safeHref("/client-portal")).toBe("/client-portal");
    expect(safeHref("/client-portal/messages")).toBe("/client-portal/messages");
    expect(safeHref("/client-portal/admin/projects/demoresetmarker00000001")).toBe("/client-portal/admin/projects/demoresetmarker00000001");
  });

  it("refuses everything else", () => {
    for (const href of [null, "", "javascript:alert(1)", "https://evil.example/client-portal", "//evil.example/client-portal", "/client-portalx", "/portal\\evil", "portal/messages", " /client-portal", "/weddings"]) {
      expect(safeHref(href), String(href)).toBeNull();
    }
  });
});
