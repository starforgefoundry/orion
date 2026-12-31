<script lang="ts">
  import { Button } from '$lib/components/ui/button';
  import ScanQrCodeIcon from '@lucide/svelte/icons/scan-qr-code';
</script>

<Button size="sm" variant="outline" aria-label="Scan AMS" href="/staff/print_requests/scan">
  <ScanQrCodeIcon /><span class="sm:hidden">Scan</span><span class="max-sm:hidden">Scan AMS</span>
</Button>
