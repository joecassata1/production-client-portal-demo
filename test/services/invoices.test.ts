import { describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import {
  addLineItem,
  checkTransition,
  createInvoice,
  deleteInvoice,
  deleteLineItem,
  getInvoice,
  invoiceTotalCents,
  listInvoices,
  updateInvoice,
} from "@/lib/services/invoices";
import { MISSING_ID, seedWorld, setupTestDb } from "../db";

setupTestDb();

describe("invoice rules (pure)", () => {
  it("totals quantity × unit price, including credits", () => {
    expect(
      invoiceTotalCents([
        { quantity: 1, unitCents: 160000 },
        { quantity: 12, unitCents: 2500 },
        { quantity: 1, unitCents: -50000 },
      ]),
    ).toBe(140000);
    expect(invoiceTotalCents([])).toBe(0);
  });

  const ok = { lineItemCount: 2, totalCents: 1000, stripePaymentCount: 0 };

  it("allows the normal path and its undo steps", () => {
    expect(checkTransition("DRAFT", "SENT", ok)).toBeNull();
    expect(checkTransition("SENT", "PAID", ok)).toBeNull();
    expect(checkTransition("SENT", "DRAFT", ok)).toBeNull();
    expect(checkTransition("PAID", "SENT", ok)).toBeNull();
    expect(checkTransition("SENT", "SENT", ok)).toBeNull();
  });

  it("refuses to send an empty or zero-total invoice", () => {
    expect(checkTransition("DRAFT", "SENT", { ...ok, lineItemCount: 0 })).toMatch(/line item/);
    expect(checkTransition("DRAFT", "SENT", { ...ok, totalCents: 0 })).toMatch(/more than \$0/);
  });

  it("refuses to skip steps", () => {
    expect(checkTransition("DRAFT", "PAID", ok)).toMatch(/can't go from DRAFT to PAID/);
    expect(checkTransition("PAID", "DRAFT", ok)).toMatch(/can't go from PAID to DRAFT/);
  });

  it("pins an invoice paid through Stripe", () => {
    expect(checkTransition("PAID", "SENT", { ...ok, stripePaymentCount: 1 })).toMatch(/Stripe/);
  });
});

async function draftWithItem(adminActor: Parameters<typeof createInvoice>[0], projectId: string) {
  const inv = await createInvoice(adminActor, projectId);
  await addLineItem(adminActor, inv.id, { description: "DJ package", quantity: 1, unitCents: 150000 });
  return inv;
}

describe("invoice service", () => {
  it("happy path: admin drafts, prices, sends; the couple sees it", async () => {
    const { admin, couple, project } = await seedWorld();
    const inv = await draftWithItem(admin.actor, project.id);

    // A couple never sees drafts, in the list or by id.
    expect(await listInvoices(couple.actor, project.id)).toHaveLength(0);
    await expect(getInvoice(couple.actor, inv.id)).rejects.toMatchObject({ code: "NOT_FOUND" });

    const sent = await updateInvoice(admin.actor, inv.id, { status: "SENT", dueAt: "2026-12-01" });
    expect(sent.status).toBe("SENT");
    expect(sent.totalCents).toBe(150000);
    expect(sent.dueAt?.toISOString()).toBe("2026-12-01T00:00:00.000Z");

    const seen = await listInvoices(couple.actor, project.id);
    expect(seen.map((i) => i.id)).toEqual([inv.id]);
    expect((await getInvoice(couple.actor, inv.id)).totalCents).toBe(150000);
  });

  it("numbers invoices sequentially across projects", async () => {
    const { admin, project, otherProject } = await seedWorld();
    const a = await createInvoice(admin.actor, project.id);
    const b = await createInvoice(admin.actor, otherProject.id);
    expect(b.number).toBe(a.number + 1);
  });

  it("wrong user: a couple can't create, change, or read another couple's invoices", async () => {
    const { admin, couple, other, project } = await seedWorld();
    await expect(createInvoice(couple.actor, project.id)).rejects.toMatchObject({ code: "FORBIDDEN" });
    const inv = await draftWithItem(admin.actor, project.id);
    await updateInvoice(admin.actor, inv.id, { status: "SENT" });
    await expect(updateInvoice(couple.actor, inv.id, { status: "PAID" })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(getInvoice(other.actor, inv.id)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(listInvoices(other.actor, project.id)).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("missing record: 404 for an unknown invoice, project, or line item", async () => {
    const { admin, project } = await seedWorld();
    await expect(getInvoice(admin.actor, MISSING_ID)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(createInvoice(admin.actor, MISSING_ID)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(updateInvoice(admin.actor, MISSING_ID, { notes: "x" })).rejects.toMatchObject({ code: "NOT_FOUND" });
    const inv = await createInvoice(admin.actor, project.id);
    await expect(deleteLineItem(admin.actor, inv.id, MISSING_ID)).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("locks line items and deletion once sent", async () => {
    const { admin, project } = await seedWorld();
    const inv = await draftWithItem(admin.actor, project.id);
    const itemId = (await getInvoice(admin.actor, inv.id)).lineItems[0].id;
    await updateInvoice(admin.actor, inv.id, { status: "SENT" });

    await expect(
      addLineItem(admin.actor, inv.id, { description: "Extra", quantity: 1, unitCents: 100 }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(deleteLineItem(admin.actor, inv.id, itemId)).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(deleteInvoice(admin.actor, inv.id)).rejects.toMatchObject({ code: "CONFLICT" });

    await updateInvoice(admin.actor, inv.id, { status: "DRAFT" });
    await deleteLineItem(admin.actor, inv.id, itemId);
    await deleteInvoice(admin.actor, inv.id);
    expect(await prisma.invoice.count()).toBe(0);
  });

  it("refuses an invalid transition with a 409, and bad input with a 422", async () => {
    const { admin, project } = await seedWorld();
    const inv = await createInvoice(admin.actor, project.id);
    await expect(updateInvoice(admin.actor, inv.id, { status: "SENT" })).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(updateInvoice(admin.actor, inv.id, { status: "VOID" })).rejects.toMatchObject({ code: "VALIDATION" });
    await expect(
      addLineItem(admin.actor, inv.id, { description: "", quantity: 1, unitCents: 100 }),
    ).rejects.toMatchObject({ code: "VALIDATION", message: "description: Description is required" });
    await expect(
      addLineItem(admin.actor, inv.id, { description: "Half", quantity: 1.5, unitCents: 100 }),
    ).rejects.toMatchObject({ code: "VALIDATION" });
  });
});
