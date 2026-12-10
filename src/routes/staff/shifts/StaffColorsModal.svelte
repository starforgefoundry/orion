<script lang="ts">
  import Modal from '$lib/frontend/components/Modal.svelte';
  import type { ModalProps } from '$lib/frontend/components/utils';
  import { submitWithToast } from '$lib/frontend/form-submit';
  import type { StaffMemberView } from '$lib/remotes/dtos/shift.dto';
  import { setStaffColor } from '$lib/remotes/endpoints/shift.remote';
  import PaletteIcon from '@lucide/svelte/icons/palette';

  interface Props extends ModalProps {
    staff: StaffMemberView[];
  }

  let { onClose, staff }: Props = $props();

  function save(member: StaffMemberView, color: string) {
    submitWithToast(() => setStaffColor({ email: member.email, color }), {
      success: `Color saved for ${member.name}`,
      error: 'Error saving the color',
    });
  }
</script>

<Modal title="Staff Colors" icon={PaletteIcon} size="sm" {onClose}>
  {#if staff.length === 0}
    <p class="text-sm text-muted-foreground">Staff appear here after they sign in to Orion.</p>
  {:else}
    <ul class="flex flex-col divide-y">
      {#each staff as member (member.email)}
        <li class="flex items-center justify-between gap-3 py-2 first:pt-0 last:pb-0">
          <label for="color-{member.email}" class="text-sm font-medium">{member.name}</label>
          <input
            id="color-{member.email}"
            type="color"
            class="h-8 w-12 cursor-pointer rounded border bg-transparent"
            value={member.color}
            onchange={(event) => save(member, event.currentTarget.value)}
          />
        </li>
      {/each}
    </ul>
  {/if}
</Modal>
