import { render } from "svelte/server";
import { readable } from "svelte/store";
import OrchardSidebar from "./OrchardSidebar.svelte";
import type { SidebarModel } from "./model";

export function renderSidebar(model: SidebarModel) {
  return render(OrchardSidebar, { props: { state: readable(model) } }).body;
}
