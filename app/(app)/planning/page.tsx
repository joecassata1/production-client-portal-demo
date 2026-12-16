import { redirect } from "next/navigation";

// /client-portal/planning is just an alias for the first tab.
export default function PlanningIndex() {
  redirect("/planning/general");
}
