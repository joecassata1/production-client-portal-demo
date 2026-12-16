import { NextRequest } from "next/server";
import { handlers } from "@/lib/auth";
import { BASE_PATH } from "@/lib/portal";

// OpenNext strips the mount before dispatch. Auth.js parses the public URL
// against its full basePath, including for OAuth callbacks.
function mounted(request: NextRequest) {
  const url = new URL(request.url);
  if (!url.pathname.startsWith("/api/auth/")) return request;
  url.pathname = BASE_PATH + url.pathname;
  return new NextRequest(url, request);
}

export const GET = (request: NextRequest) => handlers.GET(mounted(request));
export const POST = (request: NextRequest) => handlers.POST(mounted(request));
