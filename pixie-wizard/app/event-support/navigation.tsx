"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { eventHref, isEventSection, type EventSection } from "./sections";

export function EventViewFocus({ view, sections }: { view: EventSection; sections: EventSection[] }) {
  const router = useRouter();
  const previousView = useRef(view);

  useEffect(() => {
    const url = new URL(window.location.href);
    const oldSection = url.hash.slice(1);
    if (!url.search && isEventSection(oldSection) && oldSection !== "overview" && sections.includes(oldSection)) {
      router.replace(eventHref(oldSection));
    }
  }, [router, sections]);

  useEffect(() => {
    if (previousView.current === view) return;
    previousView.current = view;
    window.scrollTo(0, 0);
    document.getElementById("event-view-title")?.focus({ preventScroll: true });
  }, [view]);

  return null;
}
