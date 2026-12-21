/** Hosts the signed-in console's messaging connections. */

import type { Metadata } from "next";
import { Suspense } from "react";

import { ChannelsSettings } from "@/components/channels-settings";
import { ChannelsSkeleton } from "@/components/page-skeletons";
import { requireUser } from "@/lib/dal";
import { channelSettingsError, loadChannelSettings } from "@/lib/server/channels";

export const metadata: Metadata = { title: "Channels" };

async function ChannelSettingsContent() {
  await requireUser();
  const props = await loadChannelSettings().then(
    (initial) => ({ initial }),
    (error: unknown) => ({ initialError: channelSettingsError(error).message }),
  );
  return <ChannelsSettings {...props} />;
}

/** Channels has its own place in the rail, so its page opens on its own heading rather than under Settings' tabs. */
export default function ChannelsPage() {
  return (
    <Suspense fallback={<ChannelsSkeleton />}>
      <ChannelSettingsContent />
    </Suspense>
  );
}
