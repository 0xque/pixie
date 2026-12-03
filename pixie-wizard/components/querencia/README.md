# Querencia primitives used by Pixie

`Primitives.tsx`, `primitives.css` and `tokens.css` come from the public library at [0xque/design revision 2b348bcc](https://github.com/0xque/design/tree/2b348bcc8d2e4ac0ae4100c46f3defffdb64e1ef/public/library). The public registry is at [querencia.art](https://querencia.art/library/registry.json). The original AGPL-3.0 license and upstream notice are included. Pixie-specific composition and CSS are separate. The local Surface adds an optional heading level for document hierarchy. The rest of the primitive interfaces retain their upstream defaults.

The desktop Event Support rail uses the [native Orchard Sidebar](./orchard-sidebar/README.md) from the same pinned Querencia revision.

| Event support Wizard surface | Querencia components |
| --- | --- |
| Operator sign-in and Slack onboarding | Surface, TextField, Button, Status |
| Event settings and event list | Surface, TextField, Checkbox, Button, Status |
| Source drafting and public approval | Surface, Select, TextField, Checkbox, Button, Status |
| Answer preview and incidents | Surface, TextField, Button, Status |
| Helper inbox, review, and metrics | Surface, Status, Select, Checkbox, Button, Stat, Empty |
| Role display and OpenRouter contributions | Status, Surface, Select, TextField, Checkbox, Button |
| Casual chat consent | Surface, TextField, Checkbox, Button, Status |

Native file inputs, textareas, and disclosure elements complement the library controls.
