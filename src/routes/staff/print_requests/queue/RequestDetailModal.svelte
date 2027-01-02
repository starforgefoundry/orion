<script lang="ts">
  import { Button } from '$lib/components/ui/button';
  import * as Alert from '$lib/components/ui/alert';
  import { Spinner } from '$lib/components/ui/spinner';
  import * as Tabs from '$lib/components/ui/tabs';
  import Modal from '$lib/frontend/components/Modal.svelte';
  import QueryState from '$lib/frontend/components/QueryState.svelte';
  import type { ModalProps } from '$lib/frontend/components/utils';
  import { DESKTOP_BREAKPOINT, IsMobile } from '$lib/hooks/is-mobile.svelte';
  import FileWarningIcon from '@lucide/svelte/icons/file-warning';
  import Printer3dIcon from '@lucide/svelte/icons/printer-3d';
  import { CHECK_PARTS, plateCount } from '../farm/farm-display';
  import ProjectFiles from './ProjectFiles.svelte';
  import RequestAutoplateTab from './RequestAutoplateTab.svelte';
  import RequestComments from './RequestComments.svelte';
  import RequestDetailFooter from './RequestDetailFooter.svelte';
  import RequestFacts from './RequestFacts.svelte';
  import RequestFilesTab from './RequestFilesTab.svelte';
  import RequestPlatesTab from './RequestPlatesTab.svelte';
  import StatusIndicator from './StatusIndicator.svelte';
  import { REQUEST_DETAIL_TABS, RequestDetail } from './request-detail.svelte';
  import { REQUEST_STATUS_DISPLAY } from './utils';

  type Props = ModalProps & {
    requestId: string;
  };

  const { requestId, onClose }: Props = $props();

  const belowDesktop = new IsMobile(DESKTOP_BREAKPOINT);
  const detail = new RequestDetail(
    () => requestId,
    () => onClose(),
  );
  detail.plates.poll();
  /** On desktop the hidden tab keeps its space, so the dialog does not change its height. */
  const panelStyle = $derived(belowDesktop.current ? undefined : 'display: block !important');
  const activeTab = $derived(
    !belowDesktop.current && detail.activeTab === REQUEST_DETAIL_TABS.COMMENTS
      ? detail.defaultTab
      : detail.activeTab,
  );
</script>

{#snippet footer()}
  <RequestDetailFooter {detail} />
{/snippet}

<Modal
  title={detail.request?.projectName ?? 'Print Request'}
  size="full"
  icon={Printer3dIcon}
  onClose={() => detail.close()}
  footer={detail.hasFooterActions ? footer : undefined}
  class="flex flex-col gap-3 p-3"
>
  {#snippet headerActions()}
    {#if detail.request}
      <StatusIndicator
        display={detail.needsCheck ? CHECK_PARTS : REQUEST_STATUS_DISPLAY[detail.request.status]}
        size="lg"
      />
    {/if}
  {/snippet}

  <QueryState query={detail.query} label="print request">
    {#snippet children(request)}
      <div class="grid flex-1 gap-3 lg:grid-cols-[3fr_2fr]">
        <div class="flex min-w-0 flex-col gap-3">
          {#if detail.quoteNotice}
            <Alert.Root variant="warning">
              <FileWarningIcon />
              <Alert.Title>{detail.quoteNotice.title}</Alert.Title>
              <Alert.Description>{detail.quoteNotice.description}</Alert.Description>
            </Alert.Root>
          {/if}
          {#if detail.needsCheck}
            <div
              class="flex items-center justify-between gap-3 rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-sm font-medium"
            >
              <span>{plateCount(detail.plates.plates.length)} done</span>
              <Button size="sm" onclick={() => detail.markReady()}>Ready</Button>
            </div>
          {/if}
          <RequestFacts {detail} {request} />
          <Tabs.Root
            bind:value={() => activeTab, (tab) => (detail.activeTab = tab)}
            class="flex flex-1 flex-col"
          >
            <Tabs.List class="w-full">
              {#if detail.plates.exist}
                <Tabs.Trigger value={REQUEST_DETAIL_TABS.PLATES}>
                  Plates ({detail.plates.plates.length})
                </Tabs.Trigger>
              {/if}
              {#if detail.hasAutoplate}
                <Tabs.Trigger value={REQUEST_DETAIL_TABS.AUTOPLATE}>
                  {#if detail.autoplateWorking}<Spinner />{/if}
                  Autoplate
                </Tabs.Trigger>
              {/if}
              <Tabs.Trigger value={REQUEST_DETAIL_TABS.FILES}>
                Files ({request.files.length})
              </Tabs.Trigger>
              {#if belowDesktop.current}
                <Tabs.Trigger value={REQUEST_DETAIL_TABS.COMMENTS}>
                  Comments ({detail.commentCount})
                </Tabs.Trigger>
              {/if}
            </Tabs.List>
            <div
              class="grid flex-1 grid-cols-1 *:col-start-1 *:row-start-1 lg:[&>[hidden]]:invisible lg:[&>[hidden]]:opacity-0"
            >
              {#if detail.plates.exist}
                <Tabs.Content value={REQUEST_DETAIL_TABS.PLATES} style={panelStyle}>
                  <RequestPlatesTab {detail} />
                </Tabs.Content>
              {/if}
              {#if detail.hasAutoplate}
                <Tabs.Content value={REQUEST_DETAIL_TABS.AUTOPLATE} style={panelStyle}>
                  <RequestAutoplateTab {detail} />
                </Tabs.Content>
              {/if}
              <Tabs.Content value={REQUEST_DETAIL_TABS.FILES} style={panelStyle}>
                <div class="flex flex-col gap-3">
                  <ProjectFiles plates={detail.plates} />
                  <RequestFilesTab {detail} {request} />
                </div>
              </Tabs.Content>
              {#if belowDesktop.current}
                <Tabs.Content
                  value={REQUEST_DETAIL_TABS.COMMENTS}
                  class="flex min-h-[60dvh] flex-col"
                >
                  <RequestComments {requestId} />
                </Tabs.Content>
              {/if}
            </div>
          </Tabs.Root>
        </div>
        {#if !belowDesktop.current}
          <div class="sticky top-0 flex max-h-[calc(90dvh-9rem)] min-h-[27rem] flex-col">
            <RequestComments {requestId} />
          </div>
        {/if}
      </div>
    {/snippet}
  </QueryState>
</Modal>
