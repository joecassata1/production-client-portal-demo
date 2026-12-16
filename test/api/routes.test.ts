import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { addLineItem, createInvoice, updateInvoice } from "@/lib/services/invoices";
import { postMessage } from "@/lib/services/messages";
import { createMilestone } from "@/lib/services/timeline";
import { uploadFile } from "@/lib/services/files";
import { createToken } from "@/lib/services/tokens";
import { resetCalendarFeed } from "@/lib/services/calendar";
import { createCrewLink } from "@/lib/services/crew";
import { createEndpoint } from "@/lib/services/webhooks";
import * as planning from "@/lib/services/planning";
import { MISSING_ID, restoreDb, seedWorld, setupTestDb, snapshotDb } from "../db";
import { pdfFile } from "../fixtures";
import { api, ROUTES, type ApiResult } from "./client";

/**
 * Every /api/v1 route and method, with the four cases the build plan asks
 * for: a valid request, bad input, the wrong user, and a missing record.
 * Where a case can't apply (a list has no id to miss), it's left out and
 * the reason is noted. The last test fails if a route file exists that
 * isn't in this table.
 */

setupTestDb();

const BAD_ID = "not-an-id!";
const pdf = (name = "contract.pdf") => pdfFile(name, 32);
const form = (file: File) => {
  const f = new FormData();
  f.append("file", file);
  return f;
};

async function buildWorld() {
  const w = await seedWorld();
  const admin = w.admin.actor;
  const sent = await createInvoice(admin, w.project.id);
  await addLineItem(admin, sent.id, { description: "DJ package", quantity: 1, unitCents: 150000 });
  await updateInvoice(admin, sent.id, { status: "SENT" });
  const draft = await createInvoice(admin, w.project.id);
  const draftWithItem = await addLineItem(admin, draft.id, { description: "Uplighting", quantity: 4, unitCents: 2500 });
  const message = await postMessage(w.couple.actor, w.project.id, { body: "Hello" });
  const milestone = await createMilestone(admin, w.project.id, { title: "Deposit due" });
  const coupleFile = await uploadFile(w.couple.actor, w.project.id, pdf());
  const adminFile = await uploadFile(admin, w.project.id, pdf("vendor.pdf"));
  const coupleToken = await createToken(w.couple.actor, { name: "Riley's script" });
  await prisma.weddingDetails.create({ data: { projectId: w.project.id, photographerName: "Northlight Photo Co." } });
  await prisma.weddingDetails.create({ data: { projectId: w.otherProject.id, photographerName: "Golden Hour Photography" } });
  // The couple's message told the admin; sending the invoice told the couple.
  const adminNotice = await prisma.notification.findFirstOrThrow({ where: { userId: w.admin.user.id } });
  const endpoint = await createEndpoint(admin, { url: "https://hooks.example.com/portal-events", events: ["invoice.sent"] });
  const feed = await resetCalendarFeed(w.couple.actor, w.project.id, "http://localhost:8788");
  const crew = await createCrewLink(admin, w.project.id, { name: "DJ: Marcus" }, "http://localhost:8788");
  // The planning sheet: its default rows, plus one of each list the couple adds to.
  const sheet = await planning.getPlanningSheet(w.couple.actor, w.project.id);
  const plan = {
    member: await planning.addPartyMember(w.couple.actor, w.project.id, { bridesmaidName: "Jordan Lee" }),
    member2: await planning.addPartyMember(w.couple.actor, w.project.id, { groomsmanName: "Chris Patel" }),
    firstDance: sheet.announcements[0],
    customMoment: await planning.addAnnouncement(w.couple.actor, w.project.id, { customTitle: "Grand Entrance" }),
    song: await planning.addPlaylistSong(w.couple.actor, w.project.id, { listType: "RECEPTION_PLAYLIST", songName: "September" }),
    prelude: sheet.ceremonyMusic[0],
    customSegment: await planning.addCeremonyMusic(w.couple.actor, w.project.id, { customLabel: "Unity candle" }),
    cupidShuffle: sheet.lineDances[0],
    customDance: await planning.addLineDance(w.couple.actor, w.project.id, { name: "Git Up" }),
    slot: sheet.itinerary[0],
  };
  return { ...w, sent, draft, lineItemId: draftWithItem.lineItems[0].id, message, milestone, coupleFile, adminFile, coupleToken, adminNotice, endpoint, feed, crew, plan };
}
type World = Awaited<ReturnType<typeof buildWorld>>;

type Case = { run: (w: World) => Promise<ApiResult>; status: number; check?: (r: ApiResult, w: World) => void | Promise<void> };
type Cases = { valid: Case; badInput?: Case; wrongUser?: Case; missing?: Case };

const CASES: Record<string, Cases> = {
  "GET /api/v1/me": {
    valid: { run: (w) => api("GET", "/api/v1/me", { as: w.couple.actor }), status: 200, check: (r, w) => expect(r.body.data.id).toBe(w.couple.user.id) },
    // No input, no record: the unauthenticated sweep below covers the failure path.
  },
  "GET /api/v1/projects": {
    valid: { run: (w) => api("GET", "/api/v1/projects", { as: w.couple.actor }), status: 200, check: (r, w) => expect(r.body.data.map((p: { id: string }) => p.id)).toEqual([w.project.id]) },
    wrongUser: { run: (w) => api("GET", "/api/v1/projects", { as: w.other.actor }), status: 200, check: (r, w) => expect(r.body.data.map((p: { id: string }) => p.id)).not.toContain(w.project.id) },
  },
  "POST /api/v1/projects": {
    valid: { run: (w) => api("POST", "/api/v1/projects", { as: w.admin.actor, body: { title: "Casey & Morgan", eventDate: "2027-06-12" } }), status: 201, check: (r) => expect(r.body.data.status).toBe("LEAD") },
    badInput: { run: (w) => api("POST", "/api/v1/projects", { as: w.admin.actor, body: { title: "" } }), status: 422, check: (r) => expect(r.body.error.details[0].path).toBe("title") },
    wrongUser: { run: (w) => api("POST", "/api/v1/projects", { as: w.couple.actor, body: { title: "Mine" } }), status: 403 },
  },
  "GET /api/v1/projects/[projectId]": {
    valid: { run: (w) => api("GET", `/api/v1/projects/${w.project.id}`, { as: w.couple.actor }), status: 200 },
    badInput: { run: (w) => api("GET", `/api/v1/projects/${BAD_ID}`, { as: w.couple.actor }), status: 400 },
    wrongUser: { run: (w) => api("GET", `/api/v1/projects/${w.project.id}`, { as: w.other.actor }), status: 403 },
    missing: { run: (w) => api("GET", `/api/v1/projects/${MISSING_ID}`, { as: w.admin.actor }), status: 404 },
  },
  "PATCH /api/v1/projects/[projectId]": {
    valid: { run: (w) => api("PATCH", `/api/v1/projects/${w.project.id}`, { as: w.admin.actor, body: { status: "BOOKED" } }), status: 200, check: (r) => expect(r.body.data.status).toBe("BOOKED") },
    badInput: { run: (w) => api("PATCH", `/api/v1/projects/${w.project.id}`, { as: w.admin.actor, body: { guestCount: "lots" } }), status: 422 },
    wrongUser: { run: (w) => api("PATCH", `/api/v1/projects/${w.project.id}`, { as: w.couple.actor, body: { title: "Ours" } }), status: 403 },
    missing: { run: (w) => api("PATCH", `/api/v1/projects/${MISSING_ID}`, { as: w.admin.actor, body: { title: "x" } }), status: 404 },
  },
  "GET /api/v1/projects/[projectId]/invoices": {
    valid: { run: (w) => api("GET", `/api/v1/projects/${w.project.id}/invoices`, { as: w.couple.actor }), status: 200, check: (r, w) => expect(r.body.data.map((i: { id: string }) => i.id)).toEqual([w.sent.id]) },
    badInput: { run: (w) => api("GET", `/api/v1/projects/${BAD_ID}/invoices`, { as: w.couple.actor }), status: 400 },
    wrongUser: { run: (w) => api("GET", `/api/v1/projects/${w.project.id}/invoices`, { as: w.other.actor }), status: 403 },
    missing: { run: (w) => api("GET", `/api/v1/projects/${MISSING_ID}/invoices`, { as: w.admin.actor }), status: 404 },
  },
  "POST /api/v1/projects/[projectId]/invoices": {
    valid: { run: (w) => api("POST", `/api/v1/projects/${w.project.id}/invoices`, { as: w.admin.actor, body: { notes: "Balance" } }), status: 201, check: (r) => expect(r.body.data.status).toBe("DRAFT") },
    badInput: { run: (w) => api("POST", `/api/v1/projects/${w.project.id}/invoices`, { as: w.admin.actor, body: { dueAt: "soon" } }), status: 422 },
    wrongUser: { run: (w) => api("POST", `/api/v1/projects/${w.project.id}/invoices`, { as: w.couple.actor, body: {} }), status: 403 },
    missing: { run: (w) => api("POST", `/api/v1/projects/${MISSING_ID}/invoices`, { as: w.admin.actor, body: {} }), status: 404 },
  },
  "GET /api/v1/invoices/[invoiceId]": {
    valid: { run: (w) => api("GET", `/api/v1/invoices/${w.sent.id}`, { as: w.couple.actor }), status: 200, check: (r) => expect(r.body.data.totalCents).toBe(150000) },
    badInput: { run: (w) => api("GET", `/api/v1/invoices/${BAD_ID}`, { as: w.couple.actor }), status: 400 },
    wrongUser: { run: (w) => api("GET", `/api/v1/invoices/${w.sent.id}`, { as: w.other.actor }), status: 403 },
    missing: { run: (w) => api("GET", `/api/v1/invoices/${w.draft.id}`, { as: w.couple.actor }), status: 404 }, // drafts don't exist for couples
  },
  "PATCH /api/v1/invoices/[invoiceId]": {
    valid: { run: (w) => api("PATCH", `/api/v1/invoices/${w.sent.id}`, { as: w.admin.actor, body: { status: "PAID" } }), status: 200, check: (r) => expect(r.body.data.status).toBe("PAID") },
    badInput: { run: (w) => api("PATCH", `/api/v1/invoices/${w.sent.id}`, { as: w.admin.actor, body: { status: "VOID" } }), status: 422 },
    wrongUser: { run: (w) => api("PATCH", `/api/v1/invoices/${w.sent.id}`, { as: w.couple.actor, body: { status: "PAID" } }), status: 403 },
    missing: { run: (w) => api("PATCH", `/api/v1/invoices/${MISSING_ID}`, { as: w.admin.actor, body: { notes: "x" } }), status: 404 },
  },
  "DELETE /api/v1/invoices/[invoiceId]": {
    valid: { run: (w) => api("DELETE", `/api/v1/invoices/${w.draft.id}`, { as: w.admin.actor }), status: 204 },
    badInput: { run: (w) => api("DELETE", `/api/v1/invoices/${BAD_ID}`, { as: w.admin.actor }), status: 400 },
    wrongUser: { run: (w) => api("DELETE", `/api/v1/invoices/${w.draft.id}`, { as: w.couple.actor }), status: 403 },
    missing: { run: (w) => api("DELETE", `/api/v1/invoices/${MISSING_ID}`, { as: w.admin.actor }), status: 404 },
  },
  "POST /api/v1/invoices/[invoiceId]/line-items": {
    valid: { run: (w) => api("POST", `/api/v1/invoices/${w.draft.id}/line-items`, { as: w.admin.actor, body: { description: "Cocktail hour", quantity: 1, unitCents: 30000 } }), status: 201, check: (r) => expect(r.body.data.totalCents).toBe(40000) },
    badInput: { run: (w) => api("POST", `/api/v1/invoices/${w.draft.id}/line-items`, { as: w.admin.actor, body: { description: "x", quantity: 0, unitCents: 1 } }), status: 422 },
    wrongUser: { run: (w) => api("POST", `/api/v1/invoices/${w.draft.id}/line-items`, { as: w.couple.actor, body: { description: "x", quantity: 1, unitCents: 1 } }), status: 403 },
    missing: { run: (w) => api("POST", `/api/v1/invoices/${MISSING_ID}/line-items`, { as: w.admin.actor, body: { description: "x", quantity: 1, unitCents: 1 } }), status: 404 },
  },
  "DELETE /api/v1/invoices/[invoiceId]/line-items/[lineItemId]": {
    valid: { run: (w) => api("DELETE", `/api/v1/invoices/${w.draft.id}/line-items/${w.lineItemId}`, { as: w.admin.actor }), status: 204 },
    badInput: { run: (w) => api("DELETE", `/api/v1/invoices/${w.draft.id}/line-items/${BAD_ID}`, { as: w.admin.actor }), status: 400 },
    wrongUser: { run: (w) => api("DELETE", `/api/v1/invoices/${w.draft.id}/line-items/${w.lineItemId}`, { as: w.couple.actor }), status: 403 },
    missing: { run: (w) => api("DELETE", `/api/v1/invoices/${w.draft.id}/line-items/${MISSING_ID}`, { as: w.admin.actor }), status: 404 },
  },
  "GET /api/v1/projects/[projectId]/messages": {
    valid: { run: (w) => api("GET", `/api/v1/projects/${w.project.id}/messages?limit=10`, { as: w.couple.actor }), status: 200, check: (r) => expect(r.body.data[0].body).toBe("Hello") },
    badInput: { run: (w) => api("GET", `/api/v1/projects/${w.project.id}/messages?limit=lots`, { as: w.couple.actor }), status: 422 },
    wrongUser: { run: (w) => api("GET", `/api/v1/projects/${w.project.id}/messages`, { as: w.other.actor }), status: 403 },
    missing: { run: (w) => api("GET", `/api/v1/projects/${MISSING_ID}/messages`, { as: w.admin.actor }), status: 404 },
  },
  "POST /api/v1/projects/[projectId]/messages": {
    valid: { run: (w) => api("POST", `/api/v1/projects/${w.project.id}/messages`, { as: w.couple.actor, body: { body: "Grandparents' dance?" } }), status: 201 },
    badInput: { run: (w) => api("POST", `/api/v1/projects/${w.project.id}/messages`, { as: w.couple.actor, body: { body: "  " } }), status: 422 },
    wrongUser: { run: (w) => api("POST", `/api/v1/projects/${w.project.id}/messages`, { as: w.other.actor, body: { body: "hi" } }), status: 403 },
    missing: { run: (w) => api("POST", `/api/v1/projects/${MISSING_ID}/messages`, { as: w.couple.actor, body: { body: "hi" } }), status: 404 },
  },
  "GET /api/v1/projects/[projectId]/timeline": {
    valid: { run: (w) => api("GET", `/api/v1/projects/${w.project.id}/timeline`, { as: w.couple.actor }), status: 200, check: (r) => expect(r.body.data[0].title).toBe("Deposit due") },
    badInput: { run: (w) => api("GET", `/api/v1/projects/${BAD_ID}/timeline`, { as: w.couple.actor }), status: 400 },
    wrongUser: { run: (w) => api("GET", `/api/v1/projects/${w.project.id}/timeline`, { as: w.other.actor }), status: 403 },
    missing: { run: (w) => api("GET", `/api/v1/projects/${MISSING_ID}/timeline`, { as: w.admin.actor }), status: 404 },
  },
  "POST /api/v1/projects/[projectId]/timeline": {
    valid: { run: (w) => api("POST", `/api/v1/projects/${w.project.id}/timeline`, { as: w.admin.actor, body: { title: "Final call", dueAt: "2026-11-20" } }), status: 201 },
    badInput: { run: (w) => api("POST", `/api/v1/projects/${w.project.id}/timeline`, { as: w.admin.actor, body: { title: "" } }), status: 422 },
    wrongUser: { run: (w) => api("POST", `/api/v1/projects/${w.project.id}/timeline`, { as: w.couple.actor, body: { title: "x" } }), status: 403 },
    missing: { run: (w) => api("POST", `/api/v1/projects/${MISSING_ID}/timeline`, { as: w.admin.actor, body: { title: "x" } }), status: 404 },
  },
  "PATCH /api/v1/milestones/[milestoneId]": {
    valid: { run: (w) => api("PATCH", `/api/v1/milestones/${w.milestone.id}`, { as: w.admin.actor, body: { done: true } }), status: 200, check: (r) => expect(r.body.data.done).toBe(true) },
    badInput: { run: (w) => api("PATCH", `/api/v1/milestones/${w.milestone.id}`, { as: w.admin.actor, body: { done: "yes" } }), status: 422 },
    wrongUser: { run: (w) => api("PATCH", `/api/v1/milestones/${w.milestone.id}`, { as: w.couple.actor, body: { done: true } }), status: 403 },
    missing: { run: (w) => api("PATCH", `/api/v1/milestones/${MISSING_ID}`, { as: w.admin.actor, body: { done: true } }), status: 404 },
  },
  "DELETE /api/v1/milestones/[milestoneId]": {
    valid: { run: (w) => api("DELETE", `/api/v1/milestones/${w.milestone.id}`, { as: w.admin.actor }), status: 204 },
    badInput: { run: (w) => api("DELETE", `/api/v1/milestones/${BAD_ID}`, { as: w.admin.actor }), status: 400 },
    wrongUser: { run: (w) => api("DELETE", `/api/v1/milestones/${w.milestone.id}`, { as: w.couple.actor }), status: 403 },
    missing: { run: (w) => api("DELETE", `/api/v1/milestones/${MISSING_ID}`, { as: w.admin.actor }), status: 404 },
  },
  "GET /api/v1/projects/[projectId]/files": {
    valid: { run: (w) => api("GET", `/api/v1/projects/${w.project.id}/files`, { as: w.couple.actor }), status: 200, check: (r) => expect(r.body.data).toHaveLength(2) },
    badInput: { run: (w) => api("GET", `/api/v1/projects/${BAD_ID}/files`, { as: w.couple.actor }), status: 400 },
    wrongUser: { run: (w) => api("GET", `/api/v1/projects/${w.project.id}/files`, { as: w.other.actor }), status: 403 },
    missing: { run: (w) => api("GET", `/api/v1/projects/${MISSING_ID}/files`, { as: w.admin.actor }), status: 404 },
  },
  "POST /api/v1/projects/[projectId]/files": {
    valid: { run: (w) => api("POST", `/api/v1/projects/${w.project.id}/files`, { as: w.couple.actor, form: form(pdf("timeline.pdf")) }), status: 201, check: (r) => expect(r.body.data.name).toBe("timeline.pdf") },
    badInput: { run: (w) => api("POST", `/api/v1/projects/${w.project.id}/files`, { as: w.couple.actor, form: form(new File(["<svg/>"], "x.svg", { type: "image/svg+xml" })) }), status: 422 },
    wrongUser: { run: (w) => api("POST", `/api/v1/projects/${w.project.id}/files`, { as: w.other.actor, form: form(pdf()) }), status: 403 },
    missing: { run: (w) => api("POST", `/api/v1/projects/${MISSING_ID}/files`, { as: w.admin.actor, form: form(pdf()) }), status: 404 },
  },
  "GET /api/v1/files/[fileId]": {
    valid: { run: (w) => api("GET", `/api/v1/files/${w.coupleFile.id}`, { as: w.admin.actor }), status: 200, check: (r) => expect(r.body.data).not.toHaveProperty("storageKey") },
    badInput: { run: (w) => api("GET", `/api/v1/files/${BAD_ID}`, { as: w.couple.actor }), status: 400 },
    wrongUser: { run: (w) => api("GET", `/api/v1/files/${w.coupleFile.id}`, { as: w.other.actor }), status: 403 },
    missing: { run: (w) => api("GET", `/api/v1/files/${MISSING_ID}`, { as: w.admin.actor }), status: 404 },
  },
  "DELETE /api/v1/files/[fileId]": {
    valid: { run: (w) => api("DELETE", `/api/v1/files/${w.coupleFile.id}`, { as: w.couple.actor }), status: 204 },
    badInput: { run: (w) => api("DELETE", `/api/v1/files/${BAD_ID}`, { as: w.couple.actor }), status: 400 },
    wrongUser: { run: (w) => api("DELETE", `/api/v1/files/${w.adminFile.id}`, { as: w.couple.actor }), status: 403 }, // same project, not the uploader
    missing: { run: (w) => api("DELETE", `/api/v1/files/${MISSING_ID}`, { as: w.admin.actor }), status: 404 },
  },
  "GET /api/v1/files/[fileId]/content": {
    valid: {
      run: (w) => api("GET", `/api/v1/files/${w.coupleFile.id}/content`, { as: w.couple.actor }),
      status: 200,
      check: (r) => {
        expect(r.headers.get("content-disposition")).toBe('attachment; filename="contract.pdf"; filename*=UTF-8\'\'contract.pdf');
        expect(r.headers.get("x-content-type-options")).toBe("nosniff");
      },
    },
    badInput: { run: (w) => api("GET", `/api/v1/files/${BAD_ID}/content`, { as: w.couple.actor }), status: 400 },
    wrongUser: { run: (w) => api("GET", `/api/v1/files/${w.coupleFile.id}/content`, { as: w.other.actor }), status: 403 },
    missing: { run: (w) => api("GET", `/api/v1/files/${MISSING_ID}/content`, { as: w.admin.actor }), status: 404 },
  },
  "POST /api/v1/invoices/[invoiceId]/checkout": {
    valid: { run: (w) => api("POST", `/api/v1/invoices/${w.sent.id}/checkout`, { as: w.couple.actor, body: {} }), status: 201, check: (r) => expect(r.body.data.amountCents).toBe(150000) },
    badInput: { run: (w) => api("POST", `/api/v1/invoices/${BAD_ID}/checkout`, { as: w.couple.actor, body: {} }), status: 400 },
    wrongUser: { run: (w) => api("POST", `/api/v1/invoices/${w.sent.id}/checkout`, { as: w.other.actor, body: {} }), status: 403 },
    missing: { run: (w) => api("POST", `/api/v1/invoices/${w.draft.id}/checkout`, { as: w.couple.actor, body: {} }), status: 404 }, // drafts don't exist for couples
  },
  "GET /api/v1/invoices/[invoiceId]/payments": {
    valid: { run: (w) => api("GET", `/api/v1/invoices/${w.sent.id}/payments`, { as: w.couple.actor }), status: 200, check: (r) => expect(r.body.data).toEqual([]) },
    badInput: { run: (w) => api("GET", `/api/v1/invoices/${BAD_ID}/payments`, { as: w.couple.actor }), status: 400 },
    wrongUser: { run: (w) => api("GET", `/api/v1/invoices/${w.sent.id}/payments`, { as: w.other.actor }), status: 403 },
    missing: { run: (w) => api("GET", `/api/v1/invoices/${MISSING_ID}/payments`, { as: w.admin.actor }), status: 404 },
  },
  "GET /api/v1/search": {
    valid: {
      run: (w) => api("GET", "/api/v1/search?q=photog", { as: w.couple.actor }),
      status: 200,
      check: (r, w) => {
        expect(r.body.data.map((x: { kind: string }) => x.kind)).toEqual(["vendor"]);
        expect(r.body.data.every((x: { projectId: string }) => x.projectId === w.project.id)).toBe(true);
        expect(r.headers.get("server-timing")).toMatch(/^search;dur=[\d.]+$/);
      },
    },
    badInput: { run: (w) => api("GET", "/api/v1/search?q=p", { as: w.couple.actor }), status: 422 },
    // The wrong user gets a 200 with none of the other couple's data (search is scoped, not refused).
    wrongUser: { run: (w) => api("GET", "/api/v1/search?q=northlight", { as: w.other.actor }), status: 200, check: (r) => expect(r.body.data).toEqual([]) },
    // No record to miss: a search with no hits is an empty list.
  },
  "GET /api/v1/tokens": {
    valid: { run: (w) => api("GET", "/api/v1/tokens", { as: w.couple.actor }), status: 200, check: (r) => { expect(r.body.data).toHaveLength(1); expect(r.body.data[0]).not.toHaveProperty("tokenHash"); } },
    wrongUser: { run: (w) => api("GET", "/api/v1/tokens", { as: w.other.actor }), status: 200, check: (r) => expect(r.body.data).toHaveLength(0) },
  },
  "POST /api/v1/tokens": {
    valid: { run: (w) => api("POST", "/api/v1/tokens", { as: w.couple.actor, body: { name: "CLI" } }), status: 201, check: (r) => expect(r.body.data.token).toMatch(/^rsp_[A-Za-z0-9_-]{43}$/) },
    badInput: { run: (w) => api("POST", "/api/v1/tokens", { as: w.couple.actor, body: { name: "", expiresInDays: 9999 } }), status: 422 },
    wrongUser: { run: (w) => api("POST", "/api/v1/tokens", { token: w.coupleToken.token, body: { name: "chained" } }), status: 403 }, // a token can't mint tokens
  },
  "DELETE /api/v1/tokens/[tokenId]": {
    valid: { run: (w) => api("DELETE", `/api/v1/tokens/${w.coupleToken.record.id}`, { as: w.couple.actor }), status: 204 },
    badInput: { run: (w) => api("DELETE", `/api/v1/tokens/${BAD_ID}`, { as: w.couple.actor }), status: 400 },
    wrongUser: { run: (w) => api("DELETE", `/api/v1/tokens/${w.coupleToken.record.id}`, { as: w.other.actor }), status: 403 },
    missing: { run: (w) => api("DELETE", `/api/v1/tokens/${MISSING_ID}`, { as: w.couple.actor }), status: 404 },
  },
  "GET /api/v1/notifications": {
    valid: {
      run: (w) => api("GET", "/api/v1/notifications", { as: w.couple.actor }),
      status: 200,
      check: (r) => {
        expect(r.body.data.map((n: { type: string }) => n.type)).toEqual(["invoice.sent"]);
        expect(r.body.meta).toEqual({ unreadCount: 1 });
      },
    },
    badInput: { run: (w) => api("GET", "/api/v1/notifications?unread=maybe", { as: w.couple.actor }), status: 422 },
    // Scoped, not refused: someone else sees only their own (none).
    wrongUser: { run: (w) => api("GET", "/api/v1/notifications", { as: w.other.actor }), status: 200, check: (r) => expect(r.body.data).toEqual([]) },
  },
  "PATCH /api/v1/notifications/[notificationId]": {
    valid: { run: (w) => api("PATCH", `/api/v1/notifications/${w.adminNotice.id}`, { as: w.admin.actor, body: { read: true } }), status: 200, check: (r) => expect(r.body.data.read).toBe(true) },
    badInput: { run: (w) => api("PATCH", `/api/v1/notifications/${w.adminNotice.id}`, { as: w.admin.actor, body: { read: "yes" } }), status: 422 },
    wrongUser: { run: (w) => api("PATCH", `/api/v1/notifications/${w.adminNotice.id}`, { as: w.couple.actor, body: { read: true } }), status: 403 },
    missing: { run: (w) => api("PATCH", `/api/v1/notifications/${MISSING_ID}`, { as: w.admin.actor, body: { read: true } }), status: 404 },
  },
  "POST /api/v1/notifications/read-all": {
    valid: { run: (w) => api("POST", "/api/v1/notifications/read-all", { as: w.admin.actor, body: {} }), status: 200, check: (r) => expect(r.body.data).toEqual({ updated: 1 }) },
    // Only ever touches your own: the other couple marks nothing, and the admin's stays unread.
    wrongUser: {
      run: (w) => api("POST", "/api/v1/notifications/read-all", { as: w.other.actor, body: {} }),
      status: 200,
      check: async (r, w) => {
        expect(r.body.data).toEqual({ updated: 0 });
        expect((await prisma.notification.findUniqueOrThrow({ where: { id: w.adminNotice.id } })).readAt).toBeNull();
      },
    },
  },
  "GET /api/v1/webhook-endpoints": {
    valid: { run: (w) => api("GET", "/api/v1/webhook-endpoints", { as: w.admin.actor }), status: 200, check: (r) => { expect(r.body.data).toHaveLength(1); expect(r.body.data[0]).not.toHaveProperty("secret"); } },
    wrongUser: { run: (w) => api("GET", "/api/v1/webhook-endpoints", { as: w.couple.actor }), status: 403 },
  },
  "POST /api/v1/webhook-endpoints": {
    valid: { run: (w) => api("POST", "/api/v1/webhook-endpoints", { as: w.admin.actor, body: { url: "https://hooks.example.com/two", events: ["message.created"] } }), status: 201, check: (r) => expect(r.body.data.secret).toMatch(/^rsw_/) },
    badInput: { run: (w) => api("POST", "/api/v1/webhook-endpoints", { as: w.admin.actor, body: { url: "http://hooks.example.com/plain", events: ["message.created"] } }), status: 422, check: (r) => expect(r.body.error.details[0].path).toBe("url") },
    wrongUser: { run: (w) => api("POST", "/api/v1/webhook-endpoints", { as: w.couple.actor, body: { url: "https://hooks.example.com/mine", events: ["message.created"] } }), status: 403 },
  },
  "PATCH /api/v1/webhook-endpoints/[endpointId]": {
    valid: { run: (w) => api("PATCH", `/api/v1/webhook-endpoints/${w.endpoint.id}`, { as: w.admin.actor, body: { active: false } }), status: 200, check: (r) => expect(r.body.data.active).toBe(false) },
    badInput: { run: (w) => api("PATCH", `/api/v1/webhook-endpoints/${w.endpoint.id}`, { as: w.admin.actor, body: { events: [] } }), status: 422 },
    wrongUser: { run: (w) => api("PATCH", `/api/v1/webhook-endpoints/${w.endpoint.id}`, { as: w.couple.actor, body: { active: false } }), status: 403 },
    missing: { run: (w) => api("PATCH", `/api/v1/webhook-endpoints/${MISSING_ID}`, { as: w.admin.actor, body: { active: false } }), status: 404 },
  },
  "DELETE /api/v1/webhook-endpoints/[endpointId]": {
    valid: { run: (w) => api("DELETE", `/api/v1/webhook-endpoints/${w.endpoint.id}`, { as: w.admin.actor }), status: 204 },
    badInput: { run: (w) => api("DELETE", `/api/v1/webhook-endpoints/${BAD_ID}`, { as: w.admin.actor }), status: 400 },
    wrongUser: { run: (w) => api("DELETE", `/api/v1/webhook-endpoints/${w.endpoint.id}`, { as: w.couple.actor }), status: 403 },
    missing: { run: (w) => api("DELETE", `/api/v1/webhook-endpoints/${MISSING_ID}`, { as: w.admin.actor }), status: 404 },
  },
  "GET /api/v1/webhook-endpoints/[endpointId]/deliveries": {
    valid: { run: (w) => api("GET", `/api/v1/webhook-endpoints/${w.endpoint.id}/deliveries`, { as: w.admin.actor }), status: 200, check: (r) => expect(r.body.data).toEqual([]) },
    badInput: { run: (w) => api("GET", `/api/v1/webhook-endpoints/${BAD_ID}/deliveries`, { as: w.admin.actor }), status: 400 },
    wrongUser: { run: (w) => api("GET", `/api/v1/webhook-endpoints/${w.endpoint.id}/deliveries`, { as: w.couple.actor }), status: 403 },
    missing: { run: (w) => api("GET", `/api/v1/webhook-endpoints/${MISSING_ID}/deliveries`, { as: w.admin.actor }), status: 404 },
  },
  "POST /api/v1/webhook-endpoints/[endpointId]/test": {
    valid: {
      run: (w) => api("POST", `/api/v1/webhook-endpoints/${w.endpoint.id}/test`, { as: w.admin.actor, body: {} }),
      status: 201,
      check: (r) => expect(r.body.data).toMatchObject({ eventType: "ping", status: "SUCCEEDED", attempts: 1 }),
    },
    badInput: { run: (w) => api("POST", `/api/v1/webhook-endpoints/${BAD_ID}/test`, { as: w.admin.actor, body: {} }), status: 400 },
    wrongUser: { run: (w) => api("POST", `/api/v1/webhook-endpoints/${w.endpoint.id}/test`, { as: w.couple.actor, body: {} }), status: 403 },
    missing: { run: (w) => api("POST", `/api/v1/webhook-endpoints/${MISSING_ID}/test`, { as: w.admin.actor, body: {} }), status: 404 },
  },
  "GET /api/v1/projects/[projectId]/calendar-feed": {
    valid: { run: (w) => api("GET", `/api/v1/projects/${w.project.id}/calendar-feed`, { as: w.couple.actor }), status: 200, check: (r, w) => expect(r.body.data.url).toBe(w.feed.url) },
    badInput: { run: (w) => api("GET", `/api/v1/projects/${BAD_ID}/calendar-feed`, { as: w.couple.actor }), status: 400 },
    wrongUser: { run: (w) => api("GET", `/api/v1/projects/${w.project.id}/calendar-feed`, { as: w.other.actor }), status: 403 },
    missing: { run: (w) => api("GET", `/api/v1/projects/${MISSING_ID}/calendar-feed`, { as: w.admin.actor }), status: 404 },
  },
  "POST /api/v1/projects/[projectId]/calendar-feed": {
    valid: { run: (w) => api("POST", `/api/v1/projects/${w.project.id}/calendar-feed`, { as: w.couple.actor, body: {} }), status: 201, check: (r, w) => expect(r.body.data.url).not.toBe(w.feed.url) },
    badInput: { run: (w) => api("POST", `/api/v1/projects/${BAD_ID}/calendar-feed`, { as: w.couple.actor, body: {} }), status: 400 },
    wrongUser: { run: (w) => api("POST", `/api/v1/projects/${w.project.id}/calendar-feed`, { as: w.other.actor, body: {} }), status: 403 },
    missing: { run: (w) => api("POST", `/api/v1/projects/${MISSING_ID}/calendar-feed`, { as: w.admin.actor, body: {} }), status: 404 },
  },
  "GET /api/v1/projects/[projectId]/run-of-show": {
    valid: { run: (w) => api("GET", `/api/v1/projects/${w.project.id}/run-of-show`, { token: w.crew.token }), status: 200, check: (r) => expect(r.body.data.project.title).toBe("Riley & Sam") },
    badInput: { run: (w) => api("GET", `/api/v1/projects/${BAD_ID}/run-of-show`, { as: w.couple.actor }), status: 400 },
    wrongUser: { run: (w) => api("GET", `/api/v1/projects/${w.otherProject.id}/run-of-show`, { token: w.crew.token }), status: 403 }, // a crew link reads only its own wedding
    missing: { run: (w) => api("GET", `/api/v1/projects/${MISSING_ID}/run-of-show`, { as: w.admin.actor }), status: 404 },
  },
  "GET /api/v1/projects/[projectId]/crew-links": {
    valid: { run: (w) => api("GET", `/api/v1/projects/${w.project.id}/crew-links`, { as: w.admin.actor }), status: 200, check: (r) => { expect(r.body.data).toHaveLength(1); expect(r.body.data[0]).not.toHaveProperty("tokenHash"); } },
    badInput: { run: (w) => api("GET", `/api/v1/projects/${BAD_ID}/crew-links`, { as: w.admin.actor }), status: 400 },
    wrongUser: { run: (w) => api("GET", `/api/v1/projects/${w.project.id}/crew-links`, { as: w.couple.actor }), status: 403 },
    missing: { run: (w) => api("GET", `/api/v1/projects/${MISSING_ID}/crew-links`, { as: w.admin.actor }), status: 404 },
  },
  "POST /api/v1/projects/[projectId]/crew-links": {
    valid: {
      run: (w) => api("POST", `/api/v1/projects/${w.project.id}/crew-links`, { as: w.admin.actor, body: { name: "Lighting tech" } }),
      status: 201,
      check: (r) => expect(r.body.data.url).toMatch(/^http:\/\/localhost:8788\/client-portal\/crew#rsr_[A-Za-z0-9_-]{43}$/),
    },
    badInput: { run: (w) => api("POST", `/api/v1/projects/${w.project.id}/crew-links`, { as: w.admin.actor, body: { name: "", expiresInDays: 0 } }), status: 422 },
    wrongUser: { run: (w) => api("POST", `/api/v1/projects/${w.project.id}/crew-links`, { as: w.couple.actor, body: { name: "Cousin" } }), status: 403 },
    missing: { run: (w) => api("POST", `/api/v1/projects/${MISSING_ID}/crew-links`, { as: w.admin.actor, body: { name: "DJ" } }), status: 404 },
  },
  "DELETE /api/v1/crew-links/[crewLinkId]": {
    valid: { run: (w) => api("DELETE", `/api/v1/crew-links/${w.crew.id}`, { as: w.admin.actor }), status: 204 },
    badInput: { run: (w) => api("DELETE", `/api/v1/crew-links/${BAD_ID}`, { as: w.admin.actor }), status: 400 },
    wrongUser: { run: (w) => api("DELETE", `/api/v1/crew-links/${w.crew.id}`, { token: w.crew.token }), status: 403 }, // a link can't turn itself (or others) off
    missing: { run: (w) => api("DELETE", `/api/v1/crew-links/${MISSING_ID}`, { as: w.admin.actor }), status: 404 },
  },
  "DELETE /api/v1/projects/[projectId]/calendar-feed": {
    valid: { run: (w) => api("DELETE", `/api/v1/projects/${w.project.id}/calendar-feed`, { as: w.couple.actor }), status: 204 },
    badInput: { run: (w) => api("DELETE", `/api/v1/projects/${BAD_ID}/calendar-feed`, { as: w.couple.actor }), status: 400 },
    wrongUser: { run: (w) => api("DELETE", `/api/v1/projects/${w.project.id}/calendar-feed`, { as: w.other.actor }), status: 403 },
    missing: { run: (w) => api("DELETE", `/api/v1/projects/${MISSING_ID}/calendar-feed`, { as: w.admin.actor }), status: 404 },
  },
  "GET /api/v1/projects/[projectId]/planning": {
    valid: { run: (w) => api("GET", `/api/v1/projects/${w.project.id}/planning`, { as: w.couple.actor }), status: 200, check: (r) => { expect(r.body.data.weddingParty).toHaveLength(2); expect(r.body.data.announcements[0].eventKey).toBe("FIRST_DANCE"); } },
    badInput: { run: (w) => api("GET", `/api/v1/projects/${BAD_ID}/planning`, { as: w.couple.actor }), status: 400 },
    wrongUser: { run: (w) => api("GET", `/api/v1/projects/${w.project.id}/planning`, { as: w.other.actor }), status: 403 },
    missing: { run: (w) => api("GET", `/api/v1/projects/${MISSING_ID}/planning`, { as: w.admin.actor }), status: 404 },
  },
  "PATCH /api/v1/projects/[projectId]/planning": {
    valid: {
      run: (w) => api("PATCH", `/api/v1/projects/${w.project.id}/planning`, { as: w.couple.actor, body: { djArrival: "2:30 PM", announceLastCall: true } }),
      status: 200,
      check: (r) => expect(r.body.data).toMatchObject({ djArrival: "2:30 PM", announceLastCall: true, photographerName: "Northlight Photo Co." }),
    },
    badInput: { run: (w) => api("PATCH", `/api/v1/projects/${w.project.id}/planning`, { as: w.couple.actor, body: { linenColor: "PINK" } }), status: 422 },
    wrongUser: { run: (w) => api("PATCH", `/api/v1/projects/${w.project.id}/planning`, { as: w.other.actor, body: { djArrival: "1 PM" } }), status: 403 },
    missing: { run: (w) => api("PATCH", `/api/v1/projects/${MISSING_ID}/planning`, { as: w.admin.actor, body: { djArrival: "1 PM" } }), status: 404 },
  },
  "POST /api/v1/projects/[projectId]/planning/wedding-party": {
    valid: { run: (w) => api("POST", `/api/v1/projects/${w.project.id}/planning/wedding-party`, { as: w.couple.actor, body: { bridesmaidName: "Alex Kim", title: "Bridesmaid" } }), status: 201, check: (r) => expect(r.body.data.bridesmaidName).toBe("Alex Kim") },
    badInput: { run: (w) => api("POST", `/api/v1/projects/${w.project.id}/planning/wedding-party`, { as: w.couple.actor, body: { title: "Nobody" } }), status: 422 },
    wrongUser: { run: (w) => api("POST", `/api/v1/projects/${w.project.id}/planning/wedding-party`, { as: w.other.actor, body: { bridesmaidName: "Mallory" } }), status: 403 },
    missing: { run: (w) => api("POST", `/api/v1/projects/${MISSING_ID}/planning/wedding-party`, { as: w.admin.actor, body: { bridesmaidName: "x" } }), status: 404 },
  },
  "PATCH /api/v1/planning/wedding-party/[memberId]": {
    valid: { run: (w) => api("PATCH", `/api/v1/planning/wedding-party/${w.plan.member.id}`, { as: w.admin.actor, body: { title: "Maid of Honor" } }), status: 200, check: (r) => expect(r.body.data).toMatchObject({ bridesmaidName: "Jordan Lee", title: "Maid of Honor" }) },
    badInput: { run: (w) => api("PATCH", `/api/v1/planning/wedding-party/${w.plan.member.id}`, { as: w.couple.actor, body: { sortOrder: 1 } }), status: 422 },
    wrongUser: { run: (w) => api("PATCH", `/api/v1/planning/wedding-party/${w.plan.member.id}`, { as: w.other.actor, body: { title: "x" } }), status: 403 },
    missing: { run: (w) => api("PATCH", `/api/v1/planning/wedding-party/${MISSING_ID}`, { as: w.couple.actor, body: { title: "x" } }), status: 404 },
  },
  "DELETE /api/v1/planning/wedding-party/[memberId]": {
    valid: { run: (w) => api("DELETE", `/api/v1/planning/wedding-party/${w.plan.member.id}`, { as: w.couple.actor }), status: 204 },
    badInput: { run: (w) => api("DELETE", `/api/v1/planning/wedding-party/${BAD_ID}`, { as: w.couple.actor }), status: 400 },
    wrongUser: { run: (w) => api("DELETE", `/api/v1/planning/wedding-party/${w.plan.member.id}`, { as: w.other.actor }), status: 403 },
    missing: { run: (w) => api("DELETE", `/api/v1/planning/wedding-party/${MISSING_ID}`, { as: w.couple.actor }), status: 404 },
  },
  "POST /api/v1/planning/wedding-party/[memberId]/move": {
    valid: {
      run: (w) => api("POST", `/api/v1/planning/wedding-party/${w.plan.member2.id}/move`, { as: w.couple.actor, body: { direction: "up" } }),
      status: 200,
      check: (r, w) => expect(r.body.data.map((m: { id: string }) => m.id)).toEqual([w.plan.member2.id, w.plan.member.id]),
    },
    badInput: { run: (w) => api("POST", `/api/v1/planning/wedding-party/${w.plan.member.id}/move`, { as: w.couple.actor, body: { direction: "left" } }), status: 422 },
    wrongUser: { run: (w) => api("POST", `/api/v1/planning/wedding-party/${w.plan.member.id}/move`, { as: w.other.actor, body: { direction: "down" } }), status: 403 },
    missing: { run: (w) => api("POST", `/api/v1/planning/wedding-party/${MISSING_ID}/move`, { as: w.couple.actor, body: { direction: "down" } }), status: 404 },
  },
  "POST /api/v1/projects/[projectId]/planning/announcements": {
    valid: { run: (w) => api("POST", `/api/v1/projects/${w.project.id}/planning/announcements`, { as: w.couple.actor, body: { customTitle: "Last Dance", songName: "Don't Stop Believin'" } }), status: 201, check: (r) => expect(r.body.data.eventKey).toBe("CUSTOM") },
    badInput: { run: (w) => api("POST", `/api/v1/projects/${w.project.id}/planning/announcements`, { as: w.couple.actor, body: { songName: "No title" } }), status: 422 },
    wrongUser: { run: (w) => api("POST", `/api/v1/projects/${w.project.id}/planning/announcements`, { as: w.other.actor, body: { customTitle: "x" } }), status: 403 },
    missing: { run: (w) => api("POST", `/api/v1/projects/${MISSING_ID}/planning/announcements`, { as: w.admin.actor, body: { customTitle: "x" } }), status: 404 },
  },
  "PATCH /api/v1/planning/announcements/[announcementId]": {
    valid: { run: (w) => api("PATCH", `/api/v1/planning/announcements/${w.plan.firstDance.id}`, { as: w.couple.actor, body: { songName: "At Last", songArtist: "Etta James" } }), status: 200, check: (r) => expect(r.body.data).toMatchObject({ eventKey: "FIRST_DANCE", songName: "At Last" }) },
    badInput: { run: (w) => api("PATCH", `/api/v1/planning/announcements/${w.plan.firstDance.id}`, { as: w.couple.actor, body: { customTitle: "Renamed" } }), status: 409 }, // the six defaults keep their titles
    wrongUser: { run: (w) => api("PATCH", `/api/v1/planning/announcements/${w.plan.firstDance.id}`, { as: w.other.actor, body: { notes: "x" } }), status: 403 },
    missing: { run: (w) => api("PATCH", `/api/v1/planning/announcements/${MISSING_ID}`, { as: w.couple.actor, body: { notes: "x" } }), status: 404 },
  },
  "DELETE /api/v1/planning/announcements/[announcementId]": {
    valid: { run: (w) => api("DELETE", `/api/v1/planning/announcements/${w.plan.customMoment.id}`, { as: w.couple.actor }), status: 204 },
    badInput: { run: (w) => api("DELETE", `/api/v1/planning/announcements/${w.plan.firstDance.id}`, { as: w.couple.actor }), status: 409 }, // defaults can't be deleted
    wrongUser: { run: (w) => api("DELETE", `/api/v1/planning/announcements/${w.plan.customMoment.id}`, { as: w.other.actor }), status: 403 },
    missing: { run: (w) => api("DELETE", `/api/v1/planning/announcements/${MISSING_ID}`, { as: w.couple.actor }), status: 404 },
  },
  "POST /api/v1/projects/[projectId]/planning/playlist-songs": {
    valid: { run: (w) => api("POST", `/api/v1/projects/${w.project.id}/planning/playlist-songs`, { as: w.couple.actor, body: { listType: "DO_NOT_PLAY", songName: "Chicken Dance" } }), status: 201, check: (r) => expect(r.body.data.listType).toBe("DO_NOT_PLAY") },
    badInput: { run: (w) => api("POST", `/api/v1/projects/${w.project.id}/planning/playlist-songs`, { as: w.couple.actor, body: { listType: "SOMETIMES", songName: "x" } }), status: 422 },
    wrongUser: { run: (w) => api("POST", `/api/v1/projects/${w.project.id}/planning/playlist-songs`, { as: w.other.actor, body: { listType: "DO_NOT_PLAY", songName: "x" } }), status: 403 },
    missing: { run: (w) => api("POST", `/api/v1/projects/${MISSING_ID}/planning/playlist-songs`, { as: w.admin.actor, body: { listType: "DO_NOT_PLAY", songName: "x" } }), status: 404 },
  },
  "PATCH /api/v1/planning/playlist-songs/[songId]": {
    valid: { run: (w) => api("PATCH", `/api/v1/planning/playlist-songs/${w.plan.song.id}`, { as: w.couple.actor, body: { songArtist: "Earth, Wind & Fire" } }), status: 200, check: (r) => expect(r.body.data).toMatchObject({ songName: "September", songArtist: "Earth, Wind & Fire" }) },
    badInput: { run: (w) => api("PATCH", `/api/v1/planning/playlist-songs/${w.plan.song.id}`, { as: w.couple.actor, body: { songName: "" } }), status: 422 },
    wrongUser: { run: (w) => api("PATCH", `/api/v1/planning/playlist-songs/${w.plan.song.id}`, { as: w.other.actor, body: { notes: "x" } }), status: 403 },
    missing: { run: (w) => api("PATCH", `/api/v1/planning/playlist-songs/${MISSING_ID}`, { as: w.couple.actor, body: { notes: "x" } }), status: 404 },
  },
  "DELETE /api/v1/planning/playlist-songs/[songId]": {
    valid: { run: (w) => api("DELETE", `/api/v1/planning/playlist-songs/${w.plan.song.id}`, { as: w.couple.actor }), status: 204 },
    badInput: { run: (w) => api("DELETE", `/api/v1/planning/playlist-songs/${BAD_ID}`, { as: w.couple.actor }), status: 400 },
    wrongUser: { run: (w) => api("DELETE", `/api/v1/planning/playlist-songs/${w.plan.song.id}`, { as: w.other.actor }), status: 403 },
    missing: { run: (w) => api("DELETE", `/api/v1/planning/playlist-songs/${MISSING_ID}`, { as: w.couple.actor }), status: 404 },
  },
  "POST /api/v1/projects/[projectId]/planning/ceremony-music": {
    valid: { run: (w) => api("POST", `/api/v1/projects/${w.project.id}/planning/ceremony-music`, { as: w.couple.actor, body: { customLabel: "Sand ceremony", songName: "Canon in D" } }), status: 201, check: (r) => expect(r.body.data.segment).toBe("CUSTOM") },
    badInput: { run: (w) => api("POST", `/api/v1/projects/${w.project.id}/planning/ceremony-music`, { as: w.couple.actor, body: { songName: "No label" } }), status: 422 },
    wrongUser: { run: (w) => api("POST", `/api/v1/projects/${w.project.id}/planning/ceremony-music`, { as: w.other.actor, body: { customLabel: "x" } }), status: 403 },
    missing: { run: (w) => api("POST", `/api/v1/projects/${MISSING_ID}/planning/ceremony-music`, { as: w.admin.actor, body: { customLabel: "x" } }), status: 404 },
  },
  "PATCH /api/v1/planning/ceremony-music/[entryId]": {
    valid: { run: (w) => api("PATCH", `/api/v1/planning/ceremony-music/${w.plan.prelude.id}`, { as: w.couple.actor, body: { notes: "String quartet mix" } }), status: 200, check: (r) => expect(r.body.data).toMatchObject({ segment: "PRE_CEREMONY", notes: "String quartet mix" }) },
    badInput: { run: (w) => api("PATCH", `/api/v1/planning/ceremony-music/${w.plan.prelude.id}`, { as: w.couple.actor, body: { customLabel: "Prelude" } }), status: 409 }, // the four defaults keep their labels
    wrongUser: { run: (w) => api("PATCH", `/api/v1/planning/ceremony-music/${w.plan.prelude.id}`, { as: w.other.actor, body: { notes: "x" } }), status: 403 },
    missing: { run: (w) => api("PATCH", `/api/v1/planning/ceremony-music/${MISSING_ID}`, { as: w.couple.actor, body: { notes: "x" } }), status: 404 },
  },
  "DELETE /api/v1/planning/ceremony-music/[entryId]": {
    valid: { run: (w) => api("DELETE", `/api/v1/planning/ceremony-music/${w.plan.customSegment.id}`, { as: w.couple.actor }), status: 204 },
    badInput: { run: (w) => api("DELETE", `/api/v1/planning/ceremony-music/${w.plan.prelude.id}`, { as: w.couple.actor }), status: 409 },
    wrongUser: { run: (w) => api("DELETE", `/api/v1/planning/ceremony-music/${w.plan.customSegment.id}`, { as: w.other.actor }), status: 403 },
    missing: { run: (w) => api("DELETE", `/api/v1/planning/ceremony-music/${MISSING_ID}`, { as: w.couple.actor }), status: 404 },
  },
  "POST /api/v1/projects/[projectId]/planning/line-dances": {
    valid: { run: (w) => api("POST", `/api/v1/projects/${w.project.id}/planning/line-dances`, { as: w.couple.actor, body: { name: "Wobble Baby" } }), status: 201, check: (r) => expect(r.body.data).toMatchObject({ wanted: true, isDefault: false }) },
    badInput: { run: (w) => api("POST", `/api/v1/projects/${w.project.id}/planning/line-dances`, { as: w.couple.actor, body: { name: "" } }), status: 422 },
    wrongUser: { run: (w) => api("POST", `/api/v1/projects/${w.project.id}/planning/line-dances`, { as: w.other.actor, body: { name: "x" } }), status: 403 },
    missing: { run: (w) => api("POST", `/api/v1/projects/${MISSING_ID}/planning/line-dances`, { as: w.admin.actor, body: { name: "x" } }), status: 404 },
  },
  "PATCH /api/v1/planning/line-dances/[lineDanceId]": {
    valid: { run: (w) => api("PATCH", `/api/v1/planning/line-dances/${w.plan.cupidShuffle.id}`, { as: w.couple.actor, body: { wanted: true } }), status: 200, check: (r) => expect(r.body.data).toMatchObject({ name: "Cupid Shuffle", wanted: true }) },
    badInput: { run: (w) => api("PATCH", `/api/v1/planning/line-dances/${w.plan.cupidShuffle.id}`, { as: w.couple.actor, body: { wanted: "yes" } }), status: 422 },
    wrongUser: { run: (w) => api("PATCH", `/api/v1/planning/line-dances/${w.plan.cupidShuffle.id}`, { as: w.other.actor, body: { wanted: true } }), status: 403 },
    missing: { run: (w) => api("PATCH", `/api/v1/planning/line-dances/${MISSING_ID}`, { as: w.couple.actor, body: { wanted: true } }), status: 404 },
  },
  "DELETE /api/v1/planning/line-dances/[lineDanceId]": {
    valid: { run: (w) => api("DELETE", `/api/v1/planning/line-dances/${w.plan.customDance.id}`, { as: w.couple.actor }), status: 204 },
    badInput: { run: (w) => api("DELETE", `/api/v1/planning/line-dances/${w.plan.cupidShuffle.id}`, { as: w.couple.actor }), status: 409 }, // defaults can only be turned off
    wrongUser: { run: (w) => api("DELETE", `/api/v1/planning/line-dances/${w.plan.customDance.id}`, { as: w.other.actor }), status: 403 },
    missing: { run: (w) => api("DELETE", `/api/v1/planning/line-dances/${MISSING_ID}`, { as: w.couple.actor }), status: 404 },
  },
  "POST /api/v1/projects/[projectId]/planning/itinerary": {
    valid: { run: (w) => api("POST", `/api/v1/projects/${w.project.id}/planning/itinerary`, { as: w.couple.actor, body: { time: "1:15 AM", event: "Sparkler exit" } }), status: 201, check: (r) => expect(r.body.data.time).toBe("1:15 AM") },
    badInput: { run: (w) => api("POST", `/api/v1/projects/${w.project.id}/planning/itinerary`, { as: w.couple.actor, body: { event: "No time" } }), status: 422 },
    wrongUser: { run: (w) => api("POST", `/api/v1/projects/${w.project.id}/planning/itinerary`, { as: w.other.actor, body: { time: "1 AM" } }), status: 403 },
    missing: { run: (w) => api("POST", `/api/v1/projects/${MISSING_ID}/planning/itinerary`, { as: w.admin.actor, body: { time: "1 AM" } }), status: 404 },
  },
  "PATCH /api/v1/planning/itinerary/[itemId]": {
    valid: { run: (w) => api("PATCH", `/api/v1/planning/itinerary/${w.plan.slot.id}`, { as: w.couple.actor, body: { event: "Getting ready" } }), status: 200, check: (r) => expect(r.body.data).toMatchObject({ time: "9:00 AM", event: "Getting ready" }) },
    badInput: { run: (w) => api("PATCH", `/api/v1/planning/itinerary/${w.plan.slot.id}`, { as: w.couple.actor, body: { event: "x".repeat(501) } }), status: 422 },
    wrongUser: { run: (w) => api("PATCH", `/api/v1/planning/itinerary/${w.plan.slot.id}`, { as: w.other.actor, body: { event: "x" } }), status: 403 },
    missing: { run: (w) => api("PATCH", `/api/v1/planning/itinerary/${MISSING_ID}`, { as: w.couple.actor, body: { event: "x" } }), status: 404 },
  },
  "DELETE /api/v1/planning/itinerary/[itemId]": {
    valid: { run: (w) => api("DELETE", `/api/v1/planning/itinerary/${w.plan.slot.id}`, { as: w.couple.actor }), status: 204 },
    badInput: { run: (w) => api("DELETE", `/api/v1/planning/itinerary/${BAD_ID}`, { as: w.couple.actor }), status: 400 },
    wrongUser: { run: (w) => api("DELETE", `/api/v1/planning/itinerary/${w.plan.slot.id}`, { as: w.other.actor }), status: 403 },
    missing: { run: (w) => api("DELETE", `/api/v1/planning/itinerary/${MISSING_ID}`, { as: w.couple.actor }), status: 404 },
  },
};

/**
 * Routes without a session or token on purpose: the spec (openapi.test.ts),
 * Stripe's webhook, which is authenticated by its signature
 * (test/services/payments.test.ts), and the calendar feed, whose URL holds
 * its secret (test/services/calendar.test.ts).
 */
const PUBLIC = new Set(["GET /api/v1/openapi.json", "POST /api/v1/webhooks/stripe", "GET /api/v1/calendar/[token]"]);

// Build the world once, then restore that exact state before every test
// (test/db.ts snapshotDb/restoreDb): same isolation, a fraction of the time.
let w: World;
let snapshot: Awaited<ReturnType<typeof snapshotDb>>;
beforeAll(async () => {
  w = await buildWorld();
  snapshot = await snapshotDb();
});
beforeEach(() => restoreDb(snapshot));

for (const [route, cases] of Object.entries(CASES)) {
  describe(route, () => {
    for (const [kind, c] of Object.entries(cases) as [string, Case][]) {
      it(`${kind} → ${c.status}`, async () => {
        const r = await c.run(w);
        expect(r.status, JSON.stringify(r.body)).toBe(c.status);
        if (r.status >= 400) {
          expect(r.body.error).toMatchObject({ code: expect.any(String), message: expect.any(String) });
        }
        await c.check?.(r, w);
      });
    }
  });
}

describe("coverage", () => {
  it("every route file and method has cases here", async () => {
    const actual: string[] = [];
    for (const r of ROUTES) {
      const mod = await r.load();
      for (const m of ["GET", "POST", "PATCH", "PUT", "DELETE"]) if (m in mod) actual.push(`${m} ${r.urlPath}`);
    }
    const tested = [...Object.keys(CASES), ...PUBLIC];
    expect(actual.filter((k) => !tested.includes(k))).toEqual([]);
  });

  it("every non-public route refuses a caller with no session and no token (401)", async () => {
    for (const key of Object.keys(CASES)) {
      const [method, path] = key.split(" ");
      const concrete = path.replace(/\[\w+\]/g, MISSING_ID);
      const r = await api(method, concrete, method === "GET" || method === "DELETE" ? {} : { body: {} });
      expect(r.status, key).toBe(401);
    }
  });
});
