import type { SidebarModel } from "./model";
export function connectSidebar(target: HTMLElement, model: SidebarModel): {
  update: (model: SidebarModel) => void;
  disconnect: () => void;
};
