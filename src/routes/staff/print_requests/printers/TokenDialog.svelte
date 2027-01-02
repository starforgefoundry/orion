<script lang="ts">
  import { Button } from '$lib/components/ui/button';
  import * as InputGroup from '$lib/components/ui/input-group';
  import Modal from '$lib/frontend/components/Modal.svelte';
  import type { ModalProps } from '$lib/frontend/components/utils';
  import type { FarmButtonToken } from '$lib/remotes/dtos/print-farm.dto';
  import CopyIcon from '@lucide/svelte/icons/copy';
  import KeyRoundIcon from '@lucide/svelte/icons/key-round';
  import { toast } from 'svelte-sonner';

  let { id, token, onClose }: ModalProps & FarmButtonToken = $props();

  async function copy() {
    await navigator.clipboard.writeText(token);
    toast.success('Copied');
  }
</script>

<Modal title="Token · Button {id}" icon={KeyRoundIcon} {onClose}>
  <InputGroup.Root>
    <InputGroup.Input readonly value={token} aria-label="Token" class="font-mono text-xs" />
    <InputGroup.Addon align="inline-end">
      <InputGroup.Button size="icon-xs" aria-label="Copy" onclick={copy}
        ><CopyIcon /></InputGroup.Button
      >
    </InputGroup.Addon>
  </InputGroup.Root>
  <p class="mt-3 text-sm text-amber-800 dark:text-amber-300">Shown one time</p>
  {#snippet footer()}<Button onclick={() => onClose()}>Done</Button>{/snippet}
</Modal>
