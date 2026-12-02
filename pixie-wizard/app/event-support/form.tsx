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
      <Button type="submit" variant="secondary" disabled={pending}>{pending ? "Working…" : label}</Button>
      {result.message && <p role={result.error ? "alert" : "status"}><Status kind={result.error ? "error" : "success"}>{result.message}</Status></p>}
      {result.preview && <>
        <p>{result.preview.outcome} · {result.preview.latencyMs} ms{result.preview.cache ? " · cached quote" : ""}</p>
        {result.preview.text && <blockquote>{result.preview.text}</blockquote>}
        {result.preview.citation && <a href={result.preview.citation}>Source snapshot</a>}
      </>}
    </form>
  );
}
