export const eventSections = {
  overview: { title: "Overview" },
  sources: { title: "Knowledge" },
  inbox: { title: "Helpers" },
  preview: { title: "Preview" },
  incidents: { title: "Incidents" },
  keys: { title: "Keys" },
  settings: { title: "Settings" },
} as const;

export type EventSection = keyof typeof eventSections;

export function isEventSection(value: string): value is EventSection {
  return Object.hasOwn(eventSections, value);
}

export function eventHref(section: EventSection) {
  return section === "overview" ? "/event-support" : `/event-support?view=${section}`;
}
