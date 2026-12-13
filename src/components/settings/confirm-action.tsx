"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { useId, useState } from "react";
import { control, quiet, secondary } from "./surface";

export function ConfirmAction({ label, phrase, description, action, disabled }: {
  label: string;
  phrase: string;
  description: string;
  action: (confirmation: string) => Promise<void>;
  disabled?: boolean;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  return (
    <Dialog.Root open={open} onOpenChange={(next) => {
      if (busy) return;
      setOpen(next);
      if (next) { setValue(""); setError(""); }
    }}>
      <Dialog.Trigger asChild><button type="button" className={secondary} disabled={disabled}>{label}</button></Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/45" />
        <Dialog.Content className="fixed inset-x-4 top-1/2 z-50 mx-auto max-h-[90dvh] max-w-md -translate-y-1/2 overflow-y-auto rounded-xl border border-border-strong bg-surface p-6 text-fg shadow-xl">
          <Dialog.Title className="text-lg font-semibold">{label}?</Dialog.Title>
          <Dialog.Description className="mt-2 text-fg-2">{description}</Dialog.Description>
          <form className="mt-5" onSubmit={async (event) => {
            event.preventDefault();
            if (value !== phrase || busy) return;
            setBusy(true);
            setError("");
            try {
              await action(value);
              setOpen(false);
            } catch (err) {
              setError((err as Error).message);
            } finally {
              setBusy(false);
            }
          }}>
            <label className="mb-2 block text-sm font-medium" htmlFor={id}>Type <span className="font-mono">{phrase}</span> to confirm</label>
            <input id={id} className={control} value={value} onChange={(event) => setValue(event.target.value)} autoComplete="off" spellCheck={false} disabled={busy} />
            {error && <p role="alert" className="mt-2 text-danger">{error}</p>}
            <div className="mt-5 flex flex-wrap justify-end gap-2">
              <Dialog.Close asChild><button type="button" className={quiet} disabled={busy}>Cancel</button></Dialog.Close>
              <button className={`${secondary} text-danger`} disabled={value !== phrase || busy}>{busy ? "Working…" : label}</button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
