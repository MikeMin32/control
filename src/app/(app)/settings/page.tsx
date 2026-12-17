import { SettingsView } from "@/components/settings/settings-view";
import {
  getOrCreateSettings,
  getSetupTemplateEditor,
  getTemplateEditor,
  listCompanies,
  listServers,
} from "@/lib/services/settings";
import { probeProxmox } from "@/lib/proxmox";
import { ensureDefaultTemplate } from "@/lib/services/wipeout";
import { ensureDefaultSetupTemplate } from "@/lib/services/setup";
import { getSessionUser } from "@/lib/auth";

export default async function SettingsPage() {
  await Promise.all([ensureDefaultTemplate(), ensureDefaultSetupTemplate()]);
  const [servers, companies, template, setupTemplate, settings, proxmox, user] =
    await Promise.all([
      listServers(),
      listCompanies(),
      getTemplateEditor(),
      getSetupTemplateEditor(),
      getOrCreateSettings(),
      probeProxmox(),
      getSessionUser(),
    ]);

  return (
    <SettingsView
      servers={servers}
      companies={companies}
      template={template!}
      setupTemplate={setupTemplate!}
      timezone={settings.displayTimezone}
      proxmox={proxmox}
      privacyMode={Boolean(user?.privacyMode)}
    />
  );
}
