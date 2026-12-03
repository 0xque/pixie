import Link from "next/link";
import { notFound } from "next/navigation";
import { actor } from "@/lib/event-support/auth";
import { fixtureMode } from "@/lib/event-support/slack";
import { eventSupportEnabled } from "@/lib/event-support/config";
import { renderSidebar } from "@/components/querencia/orchard-sidebar/sidebar-server.mjs";
import { Button, Status, Surface } from "@/components/querencia/Primitives";
import { DashboardFrame, DashboardWordmark, Eyebrow } from "../_components/DashboardShell";
import { EventSupportMobileNav } from "../_components/SidebarNav";
import { dashboardNavigationSprites } from "../_components/PixelIcons";
import { ThemeToggle } from "../_components/ThemeToggle";
import { IconExit } from "../_components/icons";
import { logout } from "./actions";
import { eventViewData } from "./data";
import { ActionForm } from "./form";
import { EventViewFocus } from "./navigation";
import { HelperInbox, Incidents, Knowledge, Preview } from "./operations";
import { Overview } from "./overview";
import { eventHref, eventSections, isEventSection, type EventSection } from "./sections";
import { Keys, Settings } from "./settings";
import { Field } from "./ui";
import { OrchardSidebar } from "./sidebar";
import "@/components/querencia/orchard-sidebar/sidebar-generated.css";
import "@/components/querencia/tokens.css";
import "./event-support.css";
import "./sidebar.css";

export const dynamic = "force-dynamic";

const roles = { owner: "Organizer", helper: "Helper", contributor: "Contributor" };
const descriptions: Record<Exclude<EventSection, "overview">, string> = {
  sources: "Review and publish the sources Pixie can cite in event replies.",
  inbox: "Pick up questions that need a person and review Pixie’s recent decisions.",
  preview: "Test an event question against your approved sources.",
  incidents: "Give attendees a verified update when an event has a known issue.",
  keys: "Manage your own optional OpenRouter contribution and its event scope.",
  settings: "Manage the Slack connection, events, and optional casual chat.",
};

export default async function EventSupportPage({ searchParams }: { searchParams: Promise<{ view?: string | string[] }> }) {
  if (!eventSupportEnabled()) notFound();
  const operator = await actor();
  if (!operator) return <OperatorSignIn />;

  const fixture = fixtureMode();
  const { team, role, id } = operator;
  const owner = role === "owner";
  const sections: EventSection[] = [
    "overview",
    ...(owner ? ["sources" as const] : []),
    ...(role !== "contributor" ? ["inbox", "preview", "incidents"] as const : []),
    "keys",
    ...(owner ? ["settings" as const] : []),
  ];

  const { view: requested } = await searchParams;
  const known = typeof requested === "string" && isEventSection(requested);
  const allowed = known && sections.includes(requested);
  const view = allowed ? requested : "overview";
  const data = await eventViewData(operator, view);
  const context = data.events.length === 1 ? data.events[0].name : "Event Support";
  const description = view === "overview"
    ? role === "contributor"
      ? "See where you can contribute and manage your event-scoped key."
      : data.events.length ? "See what needs attention across your event support workspace."
        : owner ? "Set up a workspace where Pixie can answer from approved event sources." : "See support activity for your event workspace."
    : descriptions[view];

  const sidebar = {
    name: context,
    workspace: team,
    handle: id,
    role: roles[role],
    items: sections.map((item) => ({
      label: eventSections[item].title,
      href: eventHref(item),
      active: item === view,
      path: dashboardNavigationSprites[item],
    })),
  };
  return <DashboardFrame
    className="event-shell"
    headerClassName="event-shell-header"
    mainClassName="event-support q-theme"
    mainId="event-content"
    sidebar={<>
      <div className="event-rail-brand"><DashboardWordmark href="/event-support" /></div>
      <OrchardSidebar model={sidebar} markup={renderSidebar(sidebar)} />
      <form id="event-sidebar-signout" action={logout} hidden />
    </>}
    header={<>
      <div className="event-breadcrumb">
        <Link href="/event-support" prefetch={false}>Pixie</Link><span aria-hidden="true">/</span><span>{context}</span>
      </div>
      <div className="ml-auto flex shrink-0 items-center gap-2">
        <ThemeToggle />
        <form action={logout} className="event-session lg:hidden">
          <Button type="submit" variant="ghost" aria-label="Sign out" title="Sign out"><IconExit size={16} /></Button>
        </form>
      </div>
      <EventSupportMobileNav sections={sections} view={view} />
    </>}
  >
    <EventViewFocus view={view} sections={sections} />
    <header className="event-page-header">
      <div>
        <h1 id="event-view-title" tabIndex={-1}>{view === "inbox" ? "Helper inbox" : eventSections[view].title}</h1>
        <p>{description}</p>
      </div>
      <div className="event-view-meta">
        {view === "overview" && <Status>{roles[role]}</Status>}
        {fixture && view === "overview" && <Status kind="warning">Fixture mode</Status>}
        {view === "inbox" && <a href="/api/event-support/reviews" className="event-secondary-link">Export reviews</a>}
      </div>
    </header>
    {requested !== undefined && !allowed && <p className="event-feedback" role="status">{known ? "This section isn’t available to your role." : "That Event Support section couldn’t be found."}</p>}
    {view === "overview" && <Overview role={role} data={data} />}
    {view === "sources" && <Knowledge events={data.events} sources={data.sources} />}
    {view === "inbox" && <HelperInbox jobs={data.jobs} team={team} fixture={fixture} />}
    {view === "preview" && <Preview events={data.events} revisions={data.revisions} latency={data.latency} owner={owner} />}
    {view === "incidents" && <Incidents events={data.events} incidents={data.incidents} owner={owner} />}
    {view === "keys" && <Keys events={data.events} contribution={data.key} owner={owner} fixture={fixture} />}
    {view === "settings" && <Settings team={team} events={data.events} slack={data.slack} chat={data.chat} fixture={fixture} />}
    <footer className="event-footer">
      <a href="https://github.com/0xque/pixie">Pixie source</a>
      <a href="https://github.com/0xque/design/tree/2b348bcc8d2e4ac0ae4100c46f3defffdb64e1ef">Querencia components and license</a>
    </footer>
  </DashboardFrame>;
}

function OperatorSignIn() {
  return <div className="event-login pixie-night">
    <header className="event-login-header"><DashboardWordmark href="/event-support" /><ThemeToggle /></header>
    <main className="event-support q-theme event-sign-in">
      <div className="event-login-intro">
        <Eyebrow>Pixie for Slack</Eyebrow>
        <h1>Event Support</h1>
        <p>Publish the sources Pixie can cite and help attendees when an answer needs a person.</p>
      </div>
      <Surface heading="h2" title="Operator sign-in" description="Use the workspace ID, operator name, and token issued for your event.">
        <ActionForm label="Sign in">
          <Field name="team" label="Slack workspace ID" />
          <Field name="operator" label="Operator name" autoComplete="username" />
          <Field name="token" label="Operator access token" type="password" autoComplete="current-password" />
        </ActionForm>
      </Surface>
    </main>
    <div className="pixie-night-art" aria-hidden="true"><img src="/pixie-night-background.png" alt="" width={1672} height={940} /></div>
  </div>;
}
