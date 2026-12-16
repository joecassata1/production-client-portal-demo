import "server-only";
import { BASE_PATH } from "./portal";

// Native form posts receive the raw Location header. Hydrated Next.js
// actions prefix relative paths themselves. An absolute URL works for both.
export function actionUrl(path: string) {
  return new URL(BASE_PATH + path, process.env.AUTH_URL).href;
}
