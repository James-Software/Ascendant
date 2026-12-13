import Link from "next/link";
import { redirect } from "next/navigation";
import { LimitForm } from "@/components/settings/limit-form";
import { Empty, PageHeader, Section, SettingsNav, textLink } from "@/components/settings/surface";
import { accountCapView, summarizeLedger } from "@/components/tasks/ledger";
import { dollars, inference, Time, ValueRow, words } from "@/components/tasks/presentation";
import { BlockedDemo } from "@/components/tasks/task-controls";
import { getSessionUser } from "@/lib/auth/session";
import { getLimits } from "@/lib/server/settings";

const MAX_ROWS = 100;

export default async function SpendingPage() {
  const user = await getSessionUser();
  if (!user) redirect("/");
  const { limits, ledger } = await getLimits(user.id);
  const cap = limits ? accountCapView(ledger.filter((row) => row.agent_id === limits.agent_id), limits.transaction_cap_minor, new Date()) : null;
  const mixed = !!cap?.currencies.some((currency) => currency !== limits?.currency);
  const sum = cap?.summary;
  const compute = summarizeLedger(ledger, { kind: "compute" });
  const tokens = summarizeLedger(ledger, { kind: "inference" });
  const currency = mixed ? null : limits?.currency ?? null;

  return (
    <div className="mx-auto w-full max-w-[680px] px-4 py-7 sm:px-6 sm:py-10">
      <PageHeader label="Trust and safety" title="Spending" description="Set limits before delegating work, then see exactly what the app reserved and recorded." />
      <SettingsNav active="spending" />
      <Section title="Pre-run limits" description="A transaction cap of zero blocks paid approvals. Changing a cap does not revoke an existing reservation or undo a payment.">
        {limits ? <LimitForm account={limits.transaction_cap_minor} perTask={limits.per_task_cap_minor} compute={limits.compute_cap_micros} currency={limits.currency} />
          : <Empty title="Limits unavailable" description="Your agent’s spending limits haven’t been provisioned yet." />}
      </Section>
      <Section title="Try a blocked unsafe action" description="Replay a changed-payee attempt against a development fixture. The real safety gate evaluates the attempted submit; there’s no external browser or payment provider in this demo.">
        <BlockedDemo />
      </Section>
      <Section title="Spending ledger" description="Activity from the past 30 days. Open and uncertain reservations still count against the transaction cap; a settlement does not add a second charge.">
        {sum && <dl className="mb-3">
          <ValueRow label="Pending transaction reservations">{dollars(sum.pending, currency)}</ValueRow>
          <ValueRow label="Recorded transaction settlement">{dollars(sum.settled, currency)}</ValueRow>
          <ValueRow label="Uncertain transaction exposure">{dollars(sum.uncertain, currency)}</ValueRow>
          <ValueRow label="Total transaction cap exposure">{dollars(sum.exposure, currency)}</ValueRow>
          <ValueRow label="Remaining under cap">{sum.complete && !mixed ? dollars(cap?.remaining, currency) : "Unavailable"}</ValueRow>
          <ValueRow label="Recorded inference settlement">{inference(tokens.settled)}</ValueRow>
          <ValueRow label="Recorded compute settlement">{inference(compute.settled)}</ValueRow>
        </dl>}
        {mixed && <p className="mb-3 text-sm text-warning">The worker’s cap calculation includes rows in other or unknown currencies without conversion. The aggregate is shown only in raw minor units.</p>}
        {(sum?.invalid.length || compute.invalid.length || tokens.invalid.length) ? <p className="mb-3 text-sm text-warning">Unreadable ledger rows were excluded; totals are incomplete.</p> : null}
        {ledger.length > 0 ? <>
          <p className="my-4 text-xs text-fg-3">Transaction settlement reflects the app’s accounting, not payment-provider reconciliation. Some fixture reservations count toward the cap without moving real money.</p>
          <div className="overflow-x-auto" tabIndex={0} aria-label="Spending ledger entries">
            <table className="w-full min-w-[31rem] border-y border-border text-left text-xs">
              <thead className="border-b border-border text-fg-3">
                <tr><th scope="col" className="px-2 py-2 font-medium">Date</th><th scope="col" className="px-2 py-2 font-medium">Entry</th><th scope="col" className="px-2 py-2 font-medium">Status</th><th scope="col" className="px-2 py-2 text-right font-medium">Reserved</th><th scope="col" className="px-2 py-2 text-right font-medium">Settled</th></tr>
              </thead>
              <tbody className="divide-y divide-border">
                {ledger.slice(0, MAX_ROWS).map((row) => {
                  const format = (value: string) => row.kind === "transaction" ? dollars(value, row.detail.currency) : inference(value);
                  return <tr key={row.id}>
                    <td className="px-2 py-2 whitespace-nowrap"><Time value={row.created_at} compact /></td>
                    <td className="px-2 py-2 capitalize">{row.ref_type === "task" ? <Link href={`/tasks/${encodeURIComponent(row.ref_id)}`} className={textLink}>{row.kind} · task</Link> : `${row.kind} · ${words(row.ref_type)}`}</td>
                    <td className={`px-2 py-2 capitalize ${row.status === "uncertain" ? "text-warning" : ""}`}>{row.status}</td>
                    <td className="px-2 py-2 text-right tabular-nums">{format(row.reserved)}</td>
                    <td className="px-2 py-2 text-right tabular-nums">{row.status === "settled" ? format(row.settled) : "—"}</td>
                  </tr>;
                })}
              </tbody>
            </table>
          </div>
          {ledger.length > MAX_ROWS && <p className="mt-3 text-xs text-fg-3">Showing the latest {MAX_ROWS} of {ledger.length} entries in this period. Download the account export for all rows.</p>}
        </> : <Empty title="No ledger entries" description="Reservations and settlements will appear here as the app records them." />}
      </Section>
    </div>
  );
}
