import { Container } from "@/components/ui/Container";
import { PageSkeleton } from "@/components/ui/PageSkeleton";

export default function Loading() {
  return (
    <Container className="py-10 md:py-14">
      <PageSkeleton />
    </Container>
  );
}
