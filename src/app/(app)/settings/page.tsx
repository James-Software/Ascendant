import Link from "next/link";
import { redirect } from "next/navigation";
import { AccountControls, ProfileForm } from "@/components/settings/profile-form";
import { Empty, PageHeader, Section, SettingsNav, textLink } from "@/components/settings/surface";
import { ValueRow } from "@/components/tasks/presentation";
import { getSessionUser } from "@/lib/auth/session";
import { accountDeletionAvailable, getSettings } from "@/lib/server/settings";

export default async function SettingsPage() {
  const user = await getSessionUser();
  if (!user) redirect("/");
  const { profile, agent, policy, consents, models } = await getSettings(user.id);

  return (
    <div className="mx-auto w-full max-w-[680px] px-4 py-7 sm:px-6 sm:py-10">
      <PageHeader title="Settings" description="Manage your account, personal agent, and what Ascendant can do on your behalf." />
      <SettingsNav active="account" />
      {(user.mode === "dev" || profile?.is_synthetic) && <p className="mb-4 text-xs text-fg-3">{user.mode === "dev" ? "Local development account" : "Synthetic account"}</p>}
      {profile && agent ? <ProfileForm email={user.email} initial={{
        displayName: profile.display_name, timezone: profile.timezone, theme: profile.theme, agentName: agent.name, tone: agent.tone,
        instructions: typeof agent.preferences.instructions === "string" ? agent.preferences.instructions : "",
      }} /> : <Empty title="Profile unavailable" description="Your profile or agent hasn’t been provisioned yet." />}
      <Section title="Models and policy" description="Configured routes and the policy assigned to your agent. Configuration is not proof of provider access.">
        <dl>
          {models.map((route) => <ValueRow key={route.role} label={`${route.role.charAt(0).toUpperCase()}${route.role.slice(1)} model`}><span className="font-mono text-xs">{route.model}</span> · {route.effort}</ValueRow>)}
          <ValueRow label="Assigned policy">{policy?.policy_version ?? "Unassigned"}{policy && <span className="text-fg-3"> · revision {policy.revision}</span>}</ValueRow>
          <ValueRow label="Assigned playbook">{policy?.playbook_version ?? "Unassigned"}</ValueRow>
        </dl>
        <Link className={`${textLink} mt-3 inline-block`} href="/settings/integrations">See provider checks</Link>
      </Section>
      <Section title="Sharing and consent" description="Private by default. Collective permissions are managed separately from your agent preferences.">
        <dl>
          <ValueRow label="Synthetic contributions">{consents.find((consent) => consent.kind === "collective_synthetic")?.granted ? "Allowed" : "Not allowed"}</ValueRow>
          <ValueRow label="Real-errand sharing">{consents.find((consent) => consent.kind === "collective_real_errands")?.granted ? "Allowed" : "Not allowed"}</ValueRow>
        </dl>
        <Link className={`${textLink} mt-3 inline-block`} href="/collective">Manage Collective sharing</Link>
      </Section>
      <Section title="Account data" description="Save a portable copy of your Ascendant data or permanently delete this account.">
        <AccountControls canDelete={accountDeletionAvailable(user)} />
      </Section>
    </div>
  );
}
