import { hydrate, unmount } from "svelte";
import { writable } from "svelte/store";
import OrchardSidebar from "./OrchardSidebar.svelte";
import type { SidebarModel } from "./model";

export function connectSidebar(target: HTMLElement, model: SidebarModel) {
  const state = writable(model);
  const sidebar = hydrate(OrchardSidebar, { target, props: { state } });
  return { update: state.set, disconnect: () => { void unmount(sidebar); } };
}
