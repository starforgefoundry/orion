import type { Handle } from '@sveltejs/kit';

const POLICY_HEADER = 'Content-Security-Policy';
const ORCA_ROUTES = '/orca/';

/** SvelteKit gives the policy to all pages, but the other pages use scripts of Square and Google. */
export const limitOrcaPolicy: Handle = async ({ event, resolve }) => {
  const response = await resolve(event);
  const isPagePolicy = response.headers.get(POLICY_HEADER)?.includes("'nonce-");
  if (isPagePolicy && !event.route.id?.startsWith(ORCA_ROUTES)) {
    response.headers.delete(POLICY_HEADER);
  }
  return response;
};
