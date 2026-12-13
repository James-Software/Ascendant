import { redirect } from "next/navigation";
import { PreflightButton } from "@/components/settings/preflight-button";
import { PageHeader, Section, SettingsNav } from "@/components/settings/surface";
import { Time } from "@/components/tasks/presentation";
import { TaskRefresh } from "@/components/tasks/task-controls";
import { getSessionUser } from "@/lib/auth/session";
import { getIntegrations } from "@/lib/server/settings";

export default async function IntegrationsPage() {
  const user = await getSessionUser();
  if (!user) redirect("/");
  const { providers, job } = await getIntegrations(user.id);
  const active = job?.status === "queued" || job?.status === "running";

  return (
    <div className="mx-auto w-full max-w-[680px] px-4 py-7 sm:px-6 sm:py-10">
      <PageHeader title="Integrations" description="See what the worker actually checked and what still needs configuration." />
      <SettingsNav active="integrations" />
      <TaskRefresh active={active} />
      <Section title="Provider preflight" description="Queue a background check. Last recorded results stay visible while a new check is pending.">
        <PreflightButton active={active} />
        {job && <p className="mt-3 text-sm text-fg-2">Last request: <Time value={job.created_at} /> · <span className="capitalize">{job.status === "dead" ? "failed" : job.status}</span></p>}
        {job?.status === "queued" && <p className="mt-1 text-xs text-fg-3">Waiting for a worker with the research pool enabled.</p>}
      </Section>
      <Section title="Last recorded provider checks">
        <ul className="divide-y divide-border">
          {providers.map((provider) => {
            const blocked = provider.status === "unconfigured";
            const status = blocked ? "Unconfigured/blocked" : provider.status === "error" ? "Check failed"
              : provider.status === "degraded" ? "Partially verified"
              : provider.provider === "supabase" || provider.provider === "smol" ? "Configuration check passed" : "Preflight passed";
            return <li className="py-3" key={provider.provider}>
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                <p className="font-medium">{provider.name}</p>
                <span className="text-xs text-fg-3">{provider.checkedAt ? <Time value={provider.checkedAt} /> : "Not checked yet"}</span>
              </div>
              <p className="mt-1 text-sm text-fg-2"><span className={`font-medium ${provider.status !== "ok" ? "text-warning" : ""}`}>{status}:</span> {provider.reason}</p>
            </li>;
          })}
        </ul>
      </Section>
    </div>
  );
}
