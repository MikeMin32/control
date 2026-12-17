import { getSessionUser } from "@/lib/auth";
import { loadDashboard } from "@/lib/dashboard";
import { privacyName } from "@/lib/privacy";
import { DashboardView } from "@/components/dashboard/dashboard-view";

export default async function DashboardPage() {
  const user = await getSessionUser();
  const data = await loadDashboard();
  const privacy = Boolean(user?.privacyMode);
  if (privacy) {
    data.renewals.items = data.renewals.items.map((item) => ({
      ...item,
      title: privacyName(item.title),
      subtitle: privacyName(item.subtitle),
    }));
    data.servers = data.servers.map((server) => ({ ...server, name: privacyName(server.name) }));
    data.dolphins = data.dolphins.map((account) => ({
      ...account,
      name: privacyName(account.name),
      plan: privacyName(account.plan),
      cycle: privacyName(account.cycle),
    }));
    data.activity = data.activity.map((event) => ({ ...event, message: privacyName(event.message) }));
  }
  return <DashboardView data={data} />;
}
