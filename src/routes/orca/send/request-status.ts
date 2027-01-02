import type { StatusDisplay } from '$lib/frontend/components/StatusBadge.svelte';
import { PAYMENT_STATUS_DISPLAY } from '$lib/frontend/payment-status';
import type { components } from '$lib/server/farm/plugin-api';
import BuildingIcon from '@lucide/svelte/icons/building-2';
import CircleDashedIcon from '@lucide/svelte/icons/circle-dashed';
import FileTextIcon from '@lucide/svelte/icons/file-text';

export function requestStatus(request: components['schemas']['Request']): StatusDisplay {
  const { is_quote, payment_status, payer, organization_name } = request;
  if (is_quote && !payment_status)
    return { label: 'Quote request', tone: 'info', icon: FileTextIcon };
  if (payer === 'organization') {
    return {
      label: `${organization_name ?? 'Organization'} pays`,
      tone: 'neutral',
      icon: BuildingIcon,
    };
  }
  if (!payment_status) return { label: 'No payment', tone: 'warning', icon: CircleDashedIcon };
  return PAYMENT_STATUS_DISPLAY[payment_status];
}
