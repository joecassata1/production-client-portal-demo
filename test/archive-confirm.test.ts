import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { ProjectHeaderActions } from "@/app/(app)/admin/projects/[id]/ProjectHeaderActions";

vi.mock("@/app/(app)/admin/actions", () => ({ archiveProject: vi.fn(), unarchiveProject: vi.fn() }));

function controls(archived: boolean) {
  return renderToStaticMarkup(createElement(ProjectHeaderActions, { id: "test", title: "Riley & Sam", archived }));
}

it("places the named warning and Cancel / Archive choices inside a closed dialog", () => {
  const html = controls(false);
  expect(html).toContain("Archive wedding");
  const dialog = html.match(/<dialog[^>]*>.*?<\/dialog>/)?.[0];
  expect(dialog).not.toContain(" open");
  expect(dialog).toContain("Archive Riley &amp; Sam?");
  expect(dialog).toContain("lose access to their planning workspace");
  expect(dialog).toMatch(/>Cancel<.*>Archive</);
});

it("offers unarchive without a dialog", () => {
  expect(controls(true)).toContain("Unarchive");
  expect(controls(true)).not.toContain("<dialog");
});
