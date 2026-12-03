# Querencia Orchard Sidebar in Pixie

Pixie renders Querencia’s native Svelte [Sidebar](https://github.com/0xque/design/blob/2b348bcc8d2e4ac0ae4100c46f3defffdb64e1ef/orchard-preview/src/lib/components/patterns/Sidebar.svelte) and [NavItem](https://github.com/0xque/design/blob/2b348bcc8d2e4ac0ae4100c46f3defffdb64e1ef/orchard-preview/src/lib/components/ui/NavItem.svelte). Both use the Orchard catalogue pinned at Querencia revision `2b348bcc8d2e4ac0ae4100c46f3defffdb64e1ef`, which records Orchard revision `57787ae019484f48281d6ae844c9608f6782d6bb`. The Orchard AGPL-3.0-only license sits next to the source. See [Querencia’s Orchard extraction and upstream notice](https://github.com/0xque/design/blob/2b348bcc8d2e4ac0ae4100c46f3defffdb64e1ef/orchard-preview/README.md) and the [original Orchard revision](https://github.com/hackclub/orchard/tree/57787ae019484f48281d6ae844c9608f6782d6bb).

Pixie host changes, 2026-12-03

- Use the actual Sidebar panel, section rows, NavItem, collapse button, keyboard shortcut, panel geometry, and native styling. Pixie supplies the role-filtered destinations, workspace and operator labels, original pixel glyphs, and its theme values.
- The workspace link opens Overview, and the account button submits Pixie’s existing sign-out action. Orchard’s search, account menus, app tiles, and remote avatars are omitted because they have no equivalent in this workspace. Pixie leaves liquid navigation off and honors the system reduced-motion preference.
- Next’s build and dev commands compile the pinned native sources with Svelte. Next renders the same Sidebar on the server and hydrates it on desktop for navigation and collapse. The mobile workspace uses compact text links to the same destinations. The legacy dashboard keeps its navigation and separate sign-in.

The corresponding source is available under `pixie-wizard/components/querencia/orchard-sidebar/` and `pixie-wizard/app/event-support/` in the [Pixie repository](https://github.com/0xque/pixie).
