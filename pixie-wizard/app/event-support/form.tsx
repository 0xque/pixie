"use client";

import { useActionState, type ReactNode } from "react";
import { login, submit } from "./actions";
import { Button, Status } from "@/components/querencia/Primitives";

export function ActionForm({ action, children, label }: { action?: string; children?: ReactNode; label: string }) {
  const [result, run, pending] = useActionState(action ? submit : login, {});
  return (
    <form action={run} aria-label={label}>
      {action && <input type="hidden" name="action" value={action} />}
      {children}
      <Button type="submit" variant={!action || action === "preview" ? "primary" : "secondary"} disabled={pending}>{pending ? "Working…" : label}</Button>
      {result.message && <div className={result.preview ? "event-result" : undefined} role={result.error ? "alert" : "status"}>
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
