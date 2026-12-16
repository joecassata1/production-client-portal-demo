import { PageSkeleton } from "@/components/ui/PageSkeleton";

// Inside the planning layout, so the tab bar stays put while a section loads.
export default function Loading() {
  return <PageSkeleton rows={5} />;
}
