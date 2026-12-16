// Run against the four local Workers after npm run portal:dev. PORTAL_ORIGIN picks another port.
import assert from "node:assert/strict";

const origin = process.env.PORTAL_ORIGIN ?? "http://localhost:8788";
const base = "/client-portal";
let cookie = "";
async function request(path, status = 200, body) {
  const res = await fetch(origin + base + path, {
    redirect: "manual",
    method: body ? "POST" : "GET",
    headers: { origin, cookie },
    body,
  });
  assert.equal(res.status, status, path + " returned " + res.status);
  const session = res.headers.getSetCookie().find((v) => v.startsWith("client-portal.session-token="));
  if (session) {
    assert.match(session, /; Path=\/client-portal(?:;|$)/i);
    cookie = session.split(";")[0];
  }
  const text = await res.text();
  assert.doesNotMatch(text, /\/client-portal\/(?:client-portal|portal)\b/);
  console.log(status, base + path);
  return { text, location: res.headers.get("location") };
}

const signIn = await request("/sign-in");
assert.match(signIn.text, /Production Company/);
assert.match(signIn.text, /action="\/client-portal\/demo-enter"/);
assert.match(signIn.text, /Explore the demo/);
await request("/crew");
await request("/api/v1/me", 401);
await request("/api/v1/openapi.json");
await request("/api/auth/session");
const entry = await request("/demo-enter", 303, new FormData());
assert.equal(new URL(entry.location, origin).pathname, base);
assert.ok(cookie);
const dashboard = await request("");
assert.ok(dashboard.text.includes(base + "/admin"), "streamed admin redirect");
const admin = await request("/admin");
assert.match((await request("/developers")).text, /OpenAPI/);
assert.match(admin.text, /New project/);
assert.equal(JSON.parse((await request("/api/v1/me")).text).data.role, "ADMIN");

// Submit the actual server action with its rendered hidden fields, like a browser without JS.
const form = admin.text.match(/<form\b[^>]*>[\s\S]*?<\/form>/g)?.find((html) => html.includes("Client view"));
assert.ok(form);
const fields = new FormData();
const decode = (s) => s.replaceAll("&quot;", '"').replaceAll("&#x27;", "'").replaceAll("&amp;", "&");
for (const [input] of form.matchAll(/<input[^>]+>/g)) {
  const name = input.match(/ name="([^"]+)"/)?.[1];
  if (!name) continue;
  const value = input.match(/ value="([^"]*)"/)?.[1] ?? "";
  fields.append(decode(name), decode(value));
}
const client = await request("/admin", 303, fields);
assert.equal(new URL(client.location, origin).pathname.replace(/\/$/, ""), base);
assert.equal(JSON.parse((await request("/api/v1/me")).text).data.role, "COUPLE");
assert.match((await request("")).text, /Welcome/);
for (const path of ["/planning/general", "/messages", "/invoices", "/files", "/timeline", "/api/v1/projects"]) {
  await request(path);
}
console.log("PASS: Admin and Client views");
