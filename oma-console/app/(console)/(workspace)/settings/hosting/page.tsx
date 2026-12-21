import type { Metadata } from "next";

import { HostingSettings } from "@/components/hosting-settings";
import { SettingsPage } from "@/components/settings-navigation";
import { WebAddressSection } from "@/components/web-address-prompt";

import "@/components/settings-shell.css";
import "../settings.css";

export const metadata: Metadata = { title: "Hosting Settings" };

export default function HostingSettingsPage() {
  return (
    <SettingsPage current="hosting">
      <WebAddressSection />
      <HostingSettings />
    </SettingsPage>
  );
}
