export type SidebarModel = {
  name: string;
  workspace: string;
  handle: string;
  role: string;
  items: { label: string; href: string; active: boolean; path: string }[];
};
