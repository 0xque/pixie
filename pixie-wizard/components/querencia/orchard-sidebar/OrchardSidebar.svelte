<script lang="ts">
  import type { Readable } from "svelte/store";
  import type { SidebarModel } from "./model";
  import Sidebar from "./Sidebar.svelte";

  let { state }: { state: Readable<SidebarModel> } = $props();
</script>

<Sidebar model={$state} />
