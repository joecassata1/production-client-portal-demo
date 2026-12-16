import { route } from "@/lib/api/route";
import { openFile } from "@/lib/services/files";

/**
 * GET /api/v1/files/:fileId/content: the file itself. Always a download
 * (attachment), never rendered inline, never MIME-sniffed: defense in depth
 * against a file that claims one type and contains another.
 */
export const GET = route<{ fileId: string }>(async ({ actor, params }) => {
  const { file, bytes } = await openFile(actor, params.fileId);
  const asciiFallback = file.name.replace(/[^\x20-\x7e]/g, "_").replace(/["\\;\r\n]/g, "") || "download";
  const utf8Name = encodeURIComponent(file.name.replace(/[\r\n]/g, ""));
  return new Response(new Uint8Array(bytes), {
    headers: {
      "Content-Type": file.mimeType || "application/octet-stream",
      "Content-Length": String(bytes.byteLength),
      "Content-Disposition": `attachment; filename="${asciiFallback}"; filename*=UTF-8''${utf8Name}`,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store",
    },
  });
});
