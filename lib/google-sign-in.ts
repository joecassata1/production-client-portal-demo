import { signInAllowed } from "./allowlist";
import { createDemoSession, isDemoLoginEnabled } from "./demo-login";
import { ensureFreshDemoData } from "./demo-seed";
import { BASE_PATH } from "./portal";

export async function googleSignIn(email: string | null | undefined, verified: boolean) {
  if (!verified) return false;
  if (!isDemoLoginEnabled()) return signInAllowed(email);

  // A URL ends Auth.js sign-in before the adapter can create or link an
  // identity. Only the seeded client's session belongs in the demo database.
  await ensureFreshDemoData();
  return (await createDemoSession("client")) ? BASE_PATH : false;
}
