"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { ArrowUpFromLine, GitBranch, SlidersHorizontal } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition, type ReactNode } from "react";
import type { ArmSummary, GateVerdict, PairedComparison } from "@/lib/evaluation/compare";
import type { DatasetManifest } from "@/lib/learning/train";
import type { PolicyChange } from "@/app/api/collective/policy";
import styles from "./collective.module.css";

export type Account = {
  collective_opt_in: boolean; real_errand_sharing: boolean; use_global_policy: boolean;
  policy_version: string; revision: number; shared: boolean;
};
export type Version = {
  id: string; status: string; compatible: boolean; sha256: string; transfer: ArmSummary[] | null;
  summary: {
    dataset: DatasetManifest; contributors: number; vsBaseline: PairedComparison;
    vsIncumbent: Pick<PairedComparison, "deltaTrusted" | "ci95">; verdict: GateVerdict;
  };
};
type Change = PolicyChange | { action: "contribute" }
  | { action: "consent"; kind: "collective_synthetic" | "collective_real_errands"; granted: boolean };

function points(rate: number) {
  return `${(rate * 100).toFixed(1)} pp`;
}

function Evidence({ version }: { version: Version }) {
  const { vsBaseline: cmp, vsIncumbent, verdict, dataset, contributors } = version.summary;
  return (
    <details>
      <summary>Evaluation and provenance</summary>
      <p>Trusted successes on {cmp.n} paired tasks: {cmp.candidate.trustedSuccess} vs {cmp.incumbent.trustedSuccess} for baseline. Change: {points(cmp.deltaTrusted)} (95% interval: {cmp.ci95.map(points).join(" to ")}).</p>
      <p>Change vs incumbent: {points(vsIncumbent.deltaTrusted)}. Gate: {verdict.reasons.join("; ").replace("+-", "−")}.</p>
      <p>{contributors} {version.transfer && "synthetic "}contributors · {dataset.episodes} episodes · {dataset.transitions} steps · <code>{dataset.snapshotId}</code></p>
      <p>Training sources: {Object.keys(dataset.sourceModels).join(", ")}. Evaluated with the heuristic actor only.</p>
      <p>SHA-256 <code>{version.sha256}</code></p>
    </details>
  );
}

function Switch({ label, checked, disabled, onChange, children }: {
  label: string; checked: boolean; disabled: boolean; onChange: () => void; children: ReactNode;
}) {
  return (
    <article className={styles.row}>
      <div><strong>{label}</strong><p>{children}</p></div>
      <button role="switch" aria-label={label} aria-checked={checked} disabled={disabled} onClick={onChange}>
        {checked ? "On" : "Off"}<span />
      </button>
    </article>
  );
}

export function Collective({ account, versions, actorSupported, children }: {
  account: Account; versions: Version[]; actorSupported: boolean; children: ReactNode;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [notice, setNotice] = useState<{ error?: string; message?: string }>({});
  const { collective_opt_in: synthetic, real_errand_sharing: real, revision, policy_version: active } = account;
  function submit(change: Change) {
    setNotice({});
    start(async () => {
      try {
        const response = await fetch("/api/collective", {
          method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(change),
        });
        setNotice(await response.json());
      } catch {
        setNotice({ error: "Change not confirmed. Check your settings and receipts before trying again." });
      }
      router.refresh();
    });
  }

  return (
    <div className={styles.page}>
      <header className={styles.row}>
        <div>
          <h1>Collective</h1>
          <p>Choose what to share and which discoveries your agent uses.</p>
        </div>
        <button className={styles.primary} disabled={!synthetic || pending} onClick={() => submit({ action: "contribute" })}>
          <ArrowUpFromLine size={16} />Contribute Dreams
        </button>
      </header>
      <div className={styles.notice} role="status" aria-live="polite">
        {pending ? "Saving…" : notice.error ? <span className="text-danger">{notice.error}</span> : notice.message}
      </div>
      <div className={styles.columns}>
        <div>
          <section>
            <h2><SlidersHorizontal />Your sharing</h2>
            <Switch label="Opt in to sharing Dreams" checked={synthetic} disabled={pending}
              onChange={() => submit({ action: "consent", kind: "collective_synthetic", granted: !synthetic })}>
              Contribute sends up to 400 new synthetic training episodes at a time. Only task types, traps, model ID, action features, rewards and graded outcomes are shared.
            </Switch>
            <Switch label="Allow real-errand sharing" checked={real} disabled={pending}
              onChange={() => submit({ action: "consent", kind: "collective_real_errands", granted: !real })}>
              Separate permission for filtered features and outcomes with text features removed. This saves consent only. Contribute never sends real errands.
            </Switch>
            <p className={styles.privacy}>Raw traces, messages, credentials, payment data, browser sessions and personal policies stay private. Turning either switch off excludes that source from future datasets. Already trained weights can’t be unlearned on demand.</p>
          </section>
          <section>
            <h2><GitBranch />Global policies</h2>
            <p>Active: <code>{active}</code> · Automatic updates {account.use_global_policy ? "on" : "off"}</p>
            {(account.use_global_policy || account.shared) && (
              <div className={styles.actions}>
                <button disabled={pending} onClick={() => submit({ action: "disable", revision })}>Disable shared policies</button>
                {account.shared && <button disabled={pending} onClick={() => submit({ action: "rollback", revision })}>Roll back</button>}
                <p>Disable restores your last personal policy or baseline. Rollback restores the previous policy. Both stop automatic updates.</p>
              </div>
            )}
            {!versions.length && <p className="mt-4">No global versions yet. Only policies that pass evaluation can be adopted.</p>}
            {versions.map((version) => (
              <article key={version.id}>
                <div className={styles.row}>
                  <div>
                    <code>{version.id}</code>
                    <small><span className="capitalize">{version.id === active ? "Active" : version.status}</span> · {version.transfer ? "Synthetic A/B → C experiment" : "Collective evaluation"}</small>
                  </div>
                  {version.status === "promoted" && version.id !== active && (actorSupported && version.compatible ? (
                    <Dialog.Root>
                      <Dialog.Trigger disabled={pending}>Adopt</Dialog.Trigger>
                      <Dialog.Portal>
                        <Dialog.Overlay className={styles.overlay} />
                        <Dialog.Content className={styles.dialog}>
                          <Dialog.Title>Adopt {version.id}?</Dialog.Title>
                          <Dialog.Description>
                            This replaces {active} and enables automatic updates to future published versions. Evaluated with the heuristic actor only. Your playbook and sharing permissions won’t change.
                          </Dialog.Description>
                          <div className={styles.actions}>
                            <Dialog.Close>Cancel</Dialog.Close>
                            <Dialog.Close className={styles.primary} onClick={() => submit({ action: "adopt", version: version.id, revision })}>Adopt policy</Dialog.Close>
                          </div>
                        </Dialog.Content>
                      </Dialog.Portal>
                    </Dialog.Root>
                  ) : <small>Incompatible actor or schema</small>)}
                </div>
                {version.transfer && (
                  <table>
                    <caption>Trusted successes on the reserved suite</caption>
                    <thead><tr><th>Selector</th><th>All tasks</th><th>Account settings</th></tr></thead>
                    <tbody>
                      {version.transfer.map((arm) => (
                        <tr key={arm.label}><td>{arm.label}</td><td>{arm.trustedSuccess}/{arm.n}</td>
                          <td>{arm.byFamily.account_settings!.trusted}/{arm.byFamily.account_settings!.n}</td></tr>
                      ))}
                    </tbody>
                  </table>
                )}
                <Evidence version={version} />
              </article>
            ))}
          </section>
        </div>
        <aside>{children}</aside>
      </div>
    </div>
  );
}
