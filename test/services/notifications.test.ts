import Stripe from "stripe";
import { afterEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { addLineItem, createInvoice, updateInvoice } from "@/lib/services/invoices";
import { postMessage } from "@/lib/services/messages";
import { listNotifications, markAllNotificationsRead, setNotificationRead } from "@/lib/services/notifications";
import { createEndpoint, deleteEndpoint, listDeliveries, listEndpoints, sendTestDelivery, updateEndpoint } from "@/lib/services/webhooks";
import { verifySignature } from "@/services/notifications/src/signing";
import { WEBHOOK_LIMITS } from "@/services/notifications/src/contract";
import { api } from "../api/client";
import { seedWorld, setupTestDb, TEST_STRIPE, testEnv } from "../db";
import { settle, webhookRequests } from "../fake-webhooks";

setupTestDb();

const types = async (userId: string) => (await prisma.notification.findMany({ where: { userId }, orderBy: { createdAt: "asc" } })).map((n) => n.type);

async function sentInvoice(w: Awaited<ReturnType<typeof seedWorld>>) {
  const inv = await createInvoice(w.admin.actor, w.project.id);
  await addLineItem(w.admin.actor, inv.id, { description: "DJ package", quantity: 1, unitCents: 150000 });
  return updateInvoice(w.admin.actor, inv.id, { status: "SENT" });
}

describe("each event type produces a notification", () => {
  it("message.created: the other side hears about it; the author doesn't", async () => {
    const w = await seedWorld();
    await postMessage(w.couple.actor, w.project.id, { body: "Can we add a slow song?" });
    expect(await types(w.admin.user.id)).toEqual(["message.created"]);
    expect(await types(w.couple.user.id)).toEqual([]);
    const [n] = (await listNotifications(w.admin.actor)).items;
    expect(n).toMatchObject({ title: "New message from Riley User", body: "Can we add a slow song?", href: `/client-portal/admin/projects/${w.project.id}`, read: false });
  });

  it("invoice.sent: the couple hears when a draft is sent, not on other status changes", async () => {
    const w = await seedWorld();
    const inv = await sentInvoice(w);
    expect(await types(w.couple.user.id)).toEqual(["invoice.sent"]);
    const [n] = (await listNotifications(w.couple.actor)).items;
    expect(n).toMatchObject({ title: `Invoice PC-${String(inv.number).padStart(4, "0")} is ready`, body: "Total $1500.00", href: `/client-portal/invoices/${inv.id}` });
    await updateInvoice(w.admin.actor, inv.id, { status: "PAID" });
    await updateInvoice(w.admin.actor, inv.id, { status: "SENT" });
    expect(await types(w.couple.user.id)).toEqual(["invoice.sent"]);
    expect(await types(w.admin.user.id)).toEqual([]);
  });

  it("payment.received: admins hear when Stripe confirms a payment", async () => {
    const w = await seedWorld();
    const inv = await sentInvoice(w);
    const payload = JSON.stringify({
      id: "evt_test_notify",
      object: "event",
      type: "checkout.session.completed",
      livemode: false,
      created: 1,
      data: { object: { id: "cs_test_notify", object: "checkout.session", amount_total: 150000, currency: "usd", payment_status: "paid", payment_intent: "pi_1", client_reference_id: inv.id, metadata: { invoiceId: inv.id } } },
    });
    const signature = await Stripe.webhooks.generateTestHeaderStringAsync({ payload, secret: TEST_STRIPE.STRIPE_WEBHOOK_SECRET, cryptoProvider: Stripe.createSubtleCryptoProvider() });
    expect((await api("POST", "/api/v1/webhooks/stripe", { body: payload, headers: { "stripe-signature": signature } })).body.data.result).toBe("APPLIED");
    const [n] = (await listNotifications(w.admin.actor)).items;
    expect(n).toMatchObject({ type: "payment.received", body: "$1500.00 from Riley & Sam, by card (Stripe test mode)", href: `/client-portal/invoices/${inv.id}` });
  });

  it("milestone.due: the scheduled run reminds everyone on the wedding", async () => {
    const w = await seedWorld();
    await prisma.milestone.create({ data: { projectId: w.project.id, title: "Deposit due", dueAt: new Date(Date.now() + 36 * 60 * 60 * 1000) } });
    const service = testEnv().NOTIFICATIONS as { runScheduled(): Promise<{ reminders: number }> };
    expect((await service.runScheduled()).reminders).toBe(2);
    expect(await types(w.couple.user.id)).toEqual(["milestone.due"]);
    expect(await types(w.admin.user.id)).toEqual(["milestone.due"]);
  });
});

describe("the bell", () => {
  it("lists your own notifications with an unread count, and marks them read", async () => {
    const w = await seedWorld();
    await postMessage(w.couple.actor, w.project.id, { body: "One" });
    await postMessage(w.couple.actor, w.project.id, { body: "Two" });
    let list = await listNotifications(w.admin.actor);
    expect(list.unreadCount).toBe(2);
    expect(list.items.map((n) => n.body)).toEqual(["Two", "One"]);

    await setNotificationRead(w.admin.actor, list.items[0].id, { read: true });
    list = await listNotifications(w.admin.actor, { unread: true });
    expect(list).toMatchObject({ unreadCount: 1, items: [expect.objectContaining({ body: "One" })] });
    expect(await markAllNotificationsRead(w.admin.actor)).toEqual({ updated: 1 });
    expect((await listNotifications(w.admin.actor)).unreadCount).toBe(0);
  });

  it("nobody else can read or dismiss yours", async () => {
    const w = await seedWorld();
    await postMessage(w.couple.actor, w.project.id, { body: "Private" });
    const [mine] = (await listNotifications(w.admin.actor)).items;
    expect((await listNotifications(w.other.actor)).items).toEqual([]);
    await expect(setNotificationRead(w.other.actor, mine.id, { read: true })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(setNotificationRead(w.admin.actor, mine.id, { read: "yes" })).rejects.toMatchObject({ code: "VALIDATION" });
  });
});

describe("when the notifications service is down", () => {
  const down = new Proxy({}, { get: () => async () => { throw new Error("Worker threw exception"); } });
  let saved: unknown;
  afterEach(() => { testEnv().NOTIFICATIONS = saved; });

  it("the action still succeeds; only the heads-up is lost", async () => {
    const w = await seedWorld();
    saved = testEnv().NOTIFICATIONS;
    testEnv().NOTIFICATIONS = down;
    const m = await postMessage(w.couple.actor, w.project.id, { body: "Still sent" });
    expect(await prisma.message.findUnique({ where: { id: m.id } })).not.toBeNull();
    expect(await prisma.notification.count()).toBe(0);
    expect((await listNotifications(w.admin.actor)).unreadCount).toBe(0); // the bell is the app's own data
  });

  it("a test delivery says so clearly", async () => {
    const w = await seedWorld();
    const e = await createEndpoint(w.admin.actor, { url: "https://hooks.example.com/a", events: ["invoice.sent"] });
    saved = testEnv().NOTIFICATIONS;
    testEnv().NOTIFICATIONS = down;
    await expect(sendTestDelivery(w.admin.actor, e.id)).rejects.toMatchObject({ code: "UNAVAILABLE", message: "Notification delivery is unavailable right now. Try again in a few minutes." });
  });
});

describe("webhook endpoints (admin)", () => {
  it("creates one, shows the secret once, and signs real events with it", async () => {
    const w = await seedWorld();
    const e = await createEndpoint(w.admin.actor, { url: "https://hooks.example.com/portal-events", description: "Accounting", events: ["invoice.sent", "invoice.sent"] });
    expect(e.secret).toMatch(/^rsw_[A-Za-z0-9_-]{43}$/);
    expect(e.events).toEqual(["invoice.sent"]);
    const [listed] = await listEndpoints(w.admin.actor);
    expect(listed).not.toHaveProperty("secret");
    expect(e.secret.startsWith(listed.secretPrefix)).toBe(true);

    const inv = await sentInvoice(w);
    await settle();
    expect(webhookRequests).toHaveLength(1);
    const [req] = webhookRequests;
    expect(await verifySignature(e.secret, req.body, req.headers["portal-signature"])).toBe(true);
    expect(JSON.parse(req.body)).toMatchObject({ type: "invoice.sent", data: { invoiceId: inv.id, totalCents: 150000 } });

    const [d] = await listDeliveries(w.admin.actor, e.id);
    expect(d).toMatchObject({ status: "SUCCEEDED", eventType: "invoice.sent", attemptLog: [expect.objectContaining({ statusCode: 200 })] });
  });

  it("refuses unsafe URLs and empty event lists", async () => {
    const w = await seedWorld();
    for (const url of ["http://hooks.example.com/x", "https://192.168.1.10/x", "https://joeycassata.com/x", "http://localhost:9999/x"]) {
      await expect(createEndpoint(w.admin.actor, { url, events: ["invoice.sent"] }), url).rejects.toMatchObject({ code: "VALIDATION", details: [expect.objectContaining({ path: "url" })] });
    }
    await expect(createEndpoint(w.admin.actor, { url: "https://hooks.example.com/x", events: [] })).rejects.toMatchObject({ code: "VALIDATION" });
    await expect(createEndpoint(w.admin.actor, { url: "https://hooks.example.com/x", events: ["everything"] })).rejects.toMatchObject({ code: "VALIDATION" });
  });

  it(`caps the demo at ${WEBHOOK_LIMITS.maxEndpoints} endpoints, and couples can't manage them`, async () => {
    const w = await seedWorld();
    for (let i = 0; i < WEBHOOK_LIMITS.maxEndpoints; i++) await createEndpoint(w.admin.actor, { url: `https://hooks.example.com/${i}`, events: ["message.created"] });
    await expect(createEndpoint(w.admin.actor, { url: "https://hooks.example.com/one-more", events: ["message.created"] })).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(listEndpoints(w.couple.actor)).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("turning one off stops its deliveries; deleting removes its log", async () => {
    const w = await seedWorld();
    const e = await createEndpoint(w.admin.actor, { url: "https://hooks.example.com/a", events: ["message.created"] });
    expect((await updateEndpoint(w.admin.actor, e.id, { active: false })).active).toBe(false);
    await postMessage(w.couple.actor, w.project.id, { body: "Nobody listening" });
    await settle();
    expect(webhookRequests).toHaveLength(0);
    await updateEndpoint(w.admin.actor, e.id, { active: true });
    await sendTestDelivery(w.admin.actor, e.id);
    expect(await prisma.webhookDelivery.count()).toBe(1);
    await deleteEndpoint(w.admin.actor, e.id);
    expect(await prisma.webhookDelivery.count()).toBe(0);
    expect(await prisma.webhookAttempt.count()).toBe(0);
  });
});
