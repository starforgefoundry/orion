import { goto } from '$app/navigation';
import { page } from '$app/state';

const REQUEST_PARAM = 'id';

/** Names the open request in the URL and keeps the other parameters of the page. */
export function showRequestInUrl(requestId: string | null) {
  const params = new URLSearchParams(page.url.searchParams);
  if (requestId) params.set(REQUEST_PARAM, requestId);
  else params.delete(REQUEST_PARAM);
  void goto(`?${params}`, { replaceState: true, noScroll: true, keepFocus: true });
}
