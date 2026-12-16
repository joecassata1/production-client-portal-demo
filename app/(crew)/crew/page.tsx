import { CrewView } from "./CrewView";

/**
 * /client-portal/crew#rsr_...: the run-of-show for the DJ and crew.
 * Everything on it comes from the public API, called with the crew link as
 * a Bearer token; this page has no server-side data of its own.
 */
export default function CrewPage() {
  return <CrewView />;
}
