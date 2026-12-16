import { describe, expect, it } from "vitest";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { optionalDate, optionalText } from "@/lib/services/fields";
import { addLineItem, createInvoice, updateInvoice } from "@/lib/services/invoices";
import { createProject, updateProject } from "@/lib/services/projects";
import { createMilestone, toggleMilestone, updateMilestone } from "@/lib/services/timeline";
import { createEndpoint, updateEndpoint } from "@/lib/services/webhooks";
import { seedWorld, setupTestDb } from "../db";

/**
 * An update changes only the fields it names. Found 09-27-26 on the local
 * demo: ticking a milestone done erased its due date; archiving a wedding
 * erased its date and venue and reset its status to Lead; moving an invoice
 * back to Draft erased its due date; turning a webhook on erased its
 * description. The cause was in the shared field helpers (lib/services/
 * fields.ts): under Zod 4, a key left out of the request still ran through
 * their "blank means null" transform, so it came out as null ("clear it").
 */

setupTestDb();

describe("the shared field helpers", () => {
  it("leave a missing key missing, and still turn blank or null into null", () => {
    const schema = z.object({ note: optionalText(50), day: optionalDate }).partial();
    expect(schema.parse({})).toEqual({});
    expect(schema.parse({ note: "", day: null })).toEqual({ note: null, day: null });
    expect(schema.parse({ note: " hi " })).toEqual({ note: "hi" });
  });
});

describe("an update changes only the fields it names", () => {
  it("projects: a status change or archiving keeps the date, venue, and status", async () => {
    const { admin } = await seedWorld();
    const p = await createProject(admin.actor, {
      title: "Casey & Morgan",
      eventDate: "2027-06-12",
      venueName: "Lakeview Barn",
      venueCity: "Harbor Falls, NY",
      status: "PLANNING",
    });
    const kept = { eventDate: p.eventDate, venueName: "Lakeview Barn", venueCity: "Harbor Falls, NY" };

    expect(await updateProject(admin.actor, p.id, { status: "BOOKED" })).toMatchObject({ ...kept, status: "BOOKED" });
    expect(await updateProject(admin.actor, p.id, { archived: true })).toMatchObject({ ...kept, status: "BOOKED" });
    expect(await updateProject(admin.actor, p.id, { archived: false })).toMatchObject({ ...kept, status: "BOOKED", archivedAt: null });
  });

  it("milestones: ticking one done keeps its due date", async () => {
    const { admin, project } = await seedWorld();
    const m = await createMilestone(admin.actor, project.id, { title: "Final balance due", dueAt: "2026-12-03" });
    expect(await toggleMilestone(admin.actor, m.id)).toMatchObject({ done: true, dueAt: m.dueAt });
    expect(await updateMilestone(admin.actor, m.id, { title: "Balance due" })).toMatchObject({ done: true, dueAt: m.dueAt });
  });

  it("invoices: a status change keeps the due date and notes", async () => {
    const { admin, project } = await seedWorld();
    const inv = await createInvoice(admin.actor, project.id, { dueAt: "2026-12-03", notes: "Balance" });
    await addLineItem(admin.actor, inv.id, { description: "DJ package", quantity: 1, unitCents: 150000 });
    const kept = { dueAt: inv.dueAt, notes: "Balance" };
    expect(await updateInvoice(admin.actor, inv.id, { status: "SENT" })).toMatchObject({ ...kept, status: "SENT" });
    expect(await updateInvoice(admin.actor, inv.id, { status: "DRAFT" })).toMatchObject({ ...kept, status: "DRAFT" });
  });

  it("webhook endpoints: turning one on or off keeps its description", async () => {
    const { admin } = await seedWorld();
    const ep = await createEndpoint(admin.actor, {
      url: "https://hooks.example.com/portal-events",
      description: "Bookkeeping sync",
      events: ["invoice.sent"],
    });
    await updateEndpoint(admin.actor, ep.id, { active: false });
    const row = await prisma.webhookEndpoint.findUniqueOrThrow({ where: { id: ep.id } });
    expect(row).toMatchObject({ active: false, description: "Bookkeeping sync" });
  });
});
