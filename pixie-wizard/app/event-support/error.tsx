"use client";

import { Button, Surface } from "@/components/querencia/Primitives";
import { DashboardWordmark } from "../_components/DashboardShell";
import "@/components/querencia/tokens.css";
import "./event-support.css";

export default function EventSupportError({ reset }: { reset: () => void }) {
  return <div className="event-login pixie-night">
    <header className="event-login-header"><DashboardWordmark href="/event-support" /></header>
    <main className="event-support q-theme event-error">
      <h1>Event Support unavailable</h1>
      <Surface heading="h2" title="The workspace couldn’t load" description="Try loading it again. If the problem continues, contact your workspace administrator.">
        <div><Button variant="primary" onClick={reset}>Try again</Button></div>
      </Surface>
    </main>
  </div>;
}
