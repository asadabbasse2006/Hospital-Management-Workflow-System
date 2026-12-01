import AppShell from "../components/AppShell";
import { EmptyState } from "../components/ui";

// The Printing Assistant role has no implemented screens yet.
export default function PrintingPage() {
  return (
    <AppShell title="Printing Assistant" subtitle="Report printing workspace">
      <div className="card">
        <EmptyState icon="bi-printer" title="Your workspace is not available yet">
          No printing screens have been built for this role. Contact your administrator if you need access to other parts of the system.
        </EmptyState>
      </div>
    </AppShell>
  );
}
