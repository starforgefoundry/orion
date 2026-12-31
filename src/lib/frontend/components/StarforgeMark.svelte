<script lang="ts">
  import darkMark from '$lib/assets/starforge-mark-dark.svg';
  import lightMark from '$lib/assets/starforge-mark-light.svg';
  import { cn } from '$lib/frontend/cn';

  let { class: className }: { class: string } = $props();
</script>

<img src={lightMark} alt="Starforge" class={cn(className, 'dark:hidden')} />
<img src={darkMark} alt="Starforge" class={cn(className, 'hidden dark:block')} />
