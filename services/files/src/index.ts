import { WorkerEntrypoint } from "cloudflare:workers";
import type { FilesRpc, StoreRequest } from "./contract";
import { filesApi, type FilesEnv } from "./service";

/**
 * Worker entry for the files service. No public URL; the portal reaches it
 * only through its FILES service binding, calling these methods over RPC.
 */
export default class FilesService extends WorkerEntrypoint<FilesEnv> implements FilesRpc {
  store(request: StoreRequest) {
    return filesApi(this.env).store(request);
  }
  read(projectId: string, storageKey: string) {
    return filesApi(this.env).read(projectId, storageKey);
  }
  remove(projectId: string, storageKey: string) {
    return filesApi(this.env).remove(projectId, storageKey);
  }
  purgeAll() {
    return filesApi(this.env).purgeAll();
  }
  async fetch() {
    return new Response("Not found", { status: 404 });
  }
}
