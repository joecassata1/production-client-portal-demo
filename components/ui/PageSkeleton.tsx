/** Placeholder shown while a portal page renders (route loading.tsx files). */
export function PageSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div role="status" aria-label="Loading" className="flex animate-pulse flex-col gap-4">
      <div className="h-8 w-1/3 rounded-md bg-black/10" />
      <div className="h-4 w-2/3 rounded bg-black/5" />
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="h-14 rounded-xl bg-black/5" />
      ))}
    </div>
  );
}
