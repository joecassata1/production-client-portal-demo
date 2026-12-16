import { PrismaClient } from "@prisma/client";
import { PrismaD1 } from "@prisma/adapter-d1";
import { getCloudflareContext } from "@opennextjs/cloudflare";

/**
 * Prisma access for the portal demo, which runs on a Cloudflare Worker with
 * a D1 (SQLite) database.
 *
 * On Workers, the D1 binding (`env.DB`) exists only inside a request, so a
 * client can't be built once at module load the way it could on a normal
 * Node server. `prisma` is therefore a Proxy: each property access builds (or
 * reuses) a client for the current request's D1 binding. That keeps every
 * existing call site (`prisma.user.findUnique(...)`) unchanged.
 */
const clients = new WeakMap<object, PrismaClient>();

function clientForRequest(): PrismaClient {
  const { env } = getCloudflareContext();
  const db = (env as unknown as { DB: object }).DB;
  let client = clients.get(db);
  if (!client) {
    client = new PrismaClient({ adapter: new PrismaD1(db as never) });
    clients.set(db, client);
  }
  return client;
}

export const prisma = new Proxy({} as PrismaClient, {
  get(_target, prop) {
    const client = clientForRequest();
    const value = Reflect.get(client, prop, client);
    return typeof value === "function" ? value.bind(client) : value;
  },
});
