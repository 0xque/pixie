"use client";

import { useEffect, useRef, type MouseEvent } from "react";
import { useRouter } from "next/navigation";
import { connectSidebar } from "@/components/querencia/orchard-sidebar/sidebar-client.mjs";
import type { SidebarModel } from "@/components/querencia/orchard-sidebar/model";

export function OrchardSidebar({ model, markup }: { model: SidebarModel; markup: string }) {
  const router = useRouter();
  const host = useRef<HTMLDivElement>(null);
  // After hydration Svelte owns these DOM nodes. Keep React’s HTML value
  // stable across section changes and update the native component via its store.
  const initialMarkup = useRef({ __html: markup });
  const currentModel = useRef(model);
  const mounted = useRef<ReturnType<typeof connectSidebar>>(null);

  useEffect(() => {
    const element = host.current;
    if (!element) return;
    mounted.current = connectSidebar(element, currentModel.current);
    return () => {
      mounted.current?.disconnect();
      mounted.current = null;
      element.innerHTML = initialMarkup.current.__html;
    };
  }, []);

  useEffect(() => {
    currentModel.current = model;
    mounted.current?.update(model);
  }, [model]);

  function followLink(event: MouseEvent<HTMLDivElement>) {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    if (!(event.target instanceof Element)) return;
    const href = event.target.closest("a[href]")?.getAttribute("href");
    if (!href || (href !== "/event-support" && !href.startsWith("/event-support?view="))) return;
    event.preventDefault();
    router.push(href);
  }

  return <div className="event-orchard-sidebar" ref={host} onClick={followLink} dangerouslySetInnerHTML={initialMarkup.current} />;
}
