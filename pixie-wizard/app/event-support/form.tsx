"use client";

import { useActionState, useState, type ReactNode } from "react";
import { login, submit } from "./actions";
import { Button, Status } from "@/components/querencia/Primitives";

export function ActionForm({ action, children, label, primary }: { action?: string; children?: ReactNode; label: string; primary?: boolean }) {
  const [result, run, pending] = useActionState(action ? submit : login, {});
  return (
    <form action={run} aria-label={label}>
      {action && <input type="hidden" name="action" value={action} />}
      {children}
      <Button type="submit" variant={primary || !action ? "primary" : "secondary"} disabled={pending}>{pending ? "Working…" : label}</Button>
      {result.message && <div className={result.preview ? "event-result" : "event-feedback"} role={result.error ? "alert" : "status"}>
        {result.preview?.question && <p className="event-question">{result.preview.question}</p>}
        <Status kind={result.error ? "error" : result.preview?.handoff ? "warning" : "success"}>{result.message}</Status>
        {result.preview && <>
          {result.preview.text && <blockquote>{result.preview.text}</blockquote>}
          {result.preview.handoff && <p>{result.preview.handoff}</p>}
          {result.preview.citation && <a href={result.preview.citation}>Source snapshot</a>}
          <p>{result.preview.handoff && result.preview.outcome.replaceAll("_", " ") + " · "}{result.preview.latencyMs} ms{result.preview.cache ? " · cached quote" : ""}</p>
        </>}
      </div>}
    </form>
  );
}

// Keep the disclosure the operator is using open through a server action refresh.
export function Disclosure({ label, defaultOpen, children }: { label: string; defaultOpen?: boolean; children: ReactNode }) {
  const [initiallyOpen] = useState(defaultOpen);
  return <details open={initiallyOpen}><summary>{label}</summary>{children}</details>;
}
