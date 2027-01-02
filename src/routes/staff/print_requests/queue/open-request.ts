import { modalManager } from '$lib/frontend/modal-manager.svelte';
import RequestDetailModal from './RequestDetailModal.svelte';
import { showRequestInUrl } from './request-url';

/** Opens a request's detail and records it in the URL so a reload reopens it. */
export function openRequest(requestId: string) {
  showRequestInUrl(requestId);
  modalManager.show(RequestDetailModal, { requestId });
}
