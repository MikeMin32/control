import { getSessionUser } from "@/lib/auth";
import { loadDashboard, redactDashboard } from "@/lib/dashboard";
import { DashboardView } from "@/components/dashboard/dashboard-view";

export default async function DashboardPage() {
  const user = await getSessionUser();
  const data = redactDashboard(await loadDashboard(), Boolean(user?.privacyMode));
  return <DashboardView data={data} />;
}
