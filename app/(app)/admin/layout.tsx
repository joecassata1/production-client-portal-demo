import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";

/**
 * Admin layout. Gates everything under /client-portal/admin to users with
 * role === "ADMIN". Couples that try to navigate here get bounced
 * back to the portal dashboard.
 */
export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await auth();
  const role = session?.user?.role;
  if (role !== "ADMIN") {
    redirect("/");
  }

  return (
    <div className="mx-auto w-full max-w-6xl px-6 py-12 md:px-10">
      {children}
    </div>
  );
}
