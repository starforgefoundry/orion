<script lang="ts">
  import { page } from '$app/state';
  import { Button } from '$lib/components/ui/button';
  import { Spinner } from '$lib/components/ui/spinner';
  import QueryState from '$lib/frontend/components/QueryState.svelte';
  import { cn } from '$lib/frontend/cn';
  import PageHeader from '$lib/frontend/components/PageHeader.svelte';
  import { modalManager } from '$lib/frontend/modal-manager.svelte';
  import {
    getAutoplateSettings,
    getAutoplateStatus,
    getBambuddySettings,
    getBambuddyStatus,
    getCarBayAvailability,
    getCarBayPolicy,
    getCarBayRates,
    getClassSettings,
    getPrintRequestSettings,
    getPrintPricing,
    getPrintRequestSquareSettings,
  } from '$lib/remotes/endpoints/settings.remote';
  import { getFarmSettings } from '$lib/remotes/endpoints/farm-settings.remote';
  import { EMAIL_TEMPLATE_GROUP, type EmailTemplateGroup } from '$lib/utils/email-templates';
  import CalendarIcon from '@lucide/svelte/icons/calendar';
  import CarIcon from '@lucide/svelte/icons/car';
  import CircleHelpIcon from '@lucide/svelte/icons/circle-help';
  import ConciergeBellIcon from '@lucide/svelte/icons/concierge-bell';
  import CreditCardIcon from '@lucide/svelte/icons/credit-card';
  import Printer3dIcon from '@lucide/svelte/icons/printer-3d';
  import SlidersIcon from '@lucide/svelte/icons/sliders-horizontal';
  import TabletIcon from '@lucide/svelte/icons/tablet';
  import UsersIcon from '@lucide/svelte/icons/users';
  import WalletIcon from '@lucide/svelte/icons/wallet';
  import WarehouseIcon from '@lucide/svelte/icons/warehouse';
  import type { Component } from 'svelte';
  import AutoplateSettings from './AutoplateSettings.svelte';
  import BambuddySettings from './BambuddySettings.svelte';
  import BudgetSettings from './BudgetSettings.svelte';
  import CarBaySettings from './CarBaySettings.svelte';
  import ClassSettings from './ClassSettings.svelte';
  import ConnectionStatus from './ConnectionStatus.svelte';
  import EmailTemplateSettings from './EmailTemplateSettings.svelte';
  import FarmSettings from './FarmSettings.svelte';
  import FarmSwitch from './FarmSwitch.svelte';
  import KioskSettings from './KioskSettings.svelte';
  import MemberSquareSettings from './MemberSquareSettings.svelte';
  import ProfileSettings from './ProfileSettings.svelte';
  import SettingsSection from './SettingsSection.svelte';
  import SquareInfoModal from './SquareInfoModal.svelte';
  import PrintPricingSettings from './PrintPricingSettings.svelte';
  import SquareSettings from './SquareSettings.svelte';
  import SystemSettings from './SystemSettings.svelte';

  const SECTION_PARAM = 'section';

  const SECTIONS = {
    PRINTING: '3d-printing',
    FARM: 'farm',
    BUDGETS: 'budgets',
    PROFILES: 'profiles',
    SQUARE: 'square',
    CLASSES: 'classes',
    CAR_BAY: 'car-bay',
    MEMBERS: 'members',
    SERVICES: 'services',
    KIOSK: 'kiosk',
  } as const;
  type SectionId = (typeof SECTIONS)[keyof typeof SECTIONS];

  type SectionInfo = {
    id: SectionId;
    title: string;
    description?: string;
    icon: Component;
    emailTemplates?: { group: EmailTemplateGroup; description: string };
  };

  const FARM_SECTIONS: SectionInfo[] = [
    { id: SECTIONS.FARM, title: 'Farm', icon: WarehouseIcon },
    { id: SECTIONS.BUDGETS, title: 'Budgets', icon: WalletIcon },
    { id: SECTIONS.PROFILES, title: 'Profiles', icon: SlidersIcon },
  ];

  const SECTION_LIST: SectionInfo[] = [
    {
      id: SECTIONS.PRINTING,
      title: '3D Printing',
      description: 'Print request intake and the connection to the printers.',
      icon: Printer3dIcon,
      emailTemplates: {
        group: EMAIL_TEMPLATE_GROUP.PRINTING,
        description: 'Emails sent to customers as their print request moves along.',
      },
    },
    {
      id: SECTIONS.SQUARE,
      title: 'Square',
      description: 'Location and catalog items used when billing print requests.',
      icon: CreditCardIcon,
      emailTemplates: {
        group: EMAIL_TEMPLATE_GROUP.PAYMENTS,
        description: 'Payment requests for organization balances and car bay overruns.',
      },
    },
    {
      id: SECTIONS.CLASSES,
      title: 'Classes',
      description: 'Notifications for class bookings.',
      icon: CalendarIcon,
      emailTemplates: {
        group: EMAIL_TEMPLATE_GROUP.CLASSES,
        description: 'Emails sent to people who book a class.',
      },
    },
    {
      id: SECTIONS.CAR_BAY,
      title: 'Car Bay',
      description: 'Open hours, booking lengths, booking window and rates.',
      icon: CarIcon,
      emailTemplates: {
        group: EMAIL_TEMPLATE_GROUP.CAR_BAY,
        description: 'Emails sent to people who book the car bay.',
      },
    },
    {
      id: SECTIONS.MEMBERS,
      title: 'Members',
      description: 'Square day pass items and syncing memberships from Square.',
      icon: UsersIcon,
      emailTemplates: {
        group: EMAIL_TEMPLATE_GROUP.MEMBERS,
        description: 'Emails sent to members to set up their pass.',
      },
    },
    {
      id: SECTIONS.SERVICES,
      title: 'Services',
      description: 'Emails for service requests.',
      icon: ConciergeBellIcon,
      emailTemplates: {
        group: EMAIL_TEMPLATE_GROUP.SERVICES,
        description: 'Emails sent to customers as their service request moves along.',
      },
    },
    {
      id: SECTIONS.KIOSK,
      title: 'Check-in Kiosk',
      description: 'Pairing the iPad that scans member passes.',
      icon: TabletIcon,
    },
  ];

  const farmEnabled = $derived(getFarmSettings().current?.enabled ?? false);
  const [printing, ...others] = SECTION_LIST;
  const sections = $derived(farmEnabled ? [printing, ...FARM_SECTIONS, ...others] : SECTION_LIST);
  const active = $derived(
    sections.find((section) => section.id === page.url.searchParams.get(SECTION_PARAM)) ?? printing,
  );
</script>

{#snippet settingsPending()}
  <Spinner />
{/snippet}

<PageHeader title="Settings" />

<div class="flex flex-col gap-4 md:flex-row md:items-start md:gap-6">
  <nav
    aria-label="Settings sections"
    class="-mx-3 flex shrink-0 gap-1 overflow-x-auto px-3 pb-1 sm:-mx-4 sm:px-4 md:sticky md:top-4 md:mx-0 md:w-52 md:flex-col md:overflow-visible md:px-0 md:pb-0"
  >
    {#each sections as section (section.id)}
      <a
        href={`?${SECTION_PARAM}=${section.id}`}
        data-sveltekit-replacestate
        data-sveltekit-noscroll
        aria-current={active.id === section.id ? 'page' : undefined}
        class={cn(
          'flex shrink-0 items-center gap-2 rounded-md px-3 py-2 text-sm font-medium whitespace-nowrap transition-colors',
          active.id === section.id
            ? 'bg-muted text-foreground'
            : 'text-muted-foreground hover:bg-muted/50 hover:text-foreground',
        )}
      >
        <section.icon class="size-4 shrink-0" />
        {section.title}
      </a>
    {/each}
  </nav>

  <div class="flex min-w-0 flex-1 flex-col gap-6 md:max-w-3xl">
    {#if active.id === SECTIONS.PRINTING}
      <div class="flex flex-col gap-6">
        <SettingsSection
          title="Print Requests"
          description="Intake form, announcements, upload limits and notifications."
          formId="print-request-settings"
        >
          <QueryState
            query={getPrintRequestSettings()}
            label="print request settings"
            pending={settingsPending}
          >
            {#snippet children(settings)}
              <SystemSettings printRequestSettings={settings} />
            {/snippet}
          </QueryState>
        </SettingsSection>
        <SettingsSection
          title="Print Pricing"
          description="Build plate price and member discount used when billing print requests."
          formId="print-pricing-settings"
        >
          <QueryState
            query={getPrintPricing()}
            label="print pricing settings"
            pending={settingsPending}
          >
            {#snippet children(pricing)}
              <PrintPricingSettings {pricing} />
            {/snippet}
          </QueryState>
        </SettingsSection>
        <SettingsSection
          title="Autoplate"
          description="Prepares the plates of each new print request."
          formId="autoplate-settings"
        >
          <div class="flex flex-col gap-4">
            <ConnectionStatus name="Autoplate" query={getAutoplateStatus()}>
              {#snippet children(status)}
                {status.working} working · {status.queued} queued
              {/snippet}
            </ConnectionStatus>
            <QueryState
              query={getAutoplateSettings()}
              label="Autoplate settings"
              pending={settingsPending}
            >
              {#snippet children(settings)}
                <AutoplateSettings autoplateSettings={settings} />
              {/snippet}
            </QueryState>
          </div>
        </SettingsSection>
        <FarmSwitch />
        {#if !farmEnabled}
          <SettingsSection
            title="Bambuddy"
            description="Connection to the server that talks to the printers."
            formId="bambuddy-settings"
          >
            <div class="flex flex-col gap-4">
              <ConnectionStatus name="Bambuddy" query={getBambuddyStatus()}>
                {#snippet children(status)}
                  Signed in as {status.username} · {status.printerCount}
                  {status.printerCount === 1 ? 'printer' : 'printers'}
                {/snippet}
              </ConnectionStatus>
              <QueryState
                query={getBambuddySettings()}
                label="Bambuddy settings"
                pending={settingsPending}
              >
                {#snippet children(settings)}
                  <BambuddySettings bambuddySettings={settings} />
                {/snippet}
              </QueryState>
            </div>
          </SettingsSection>
        {/if}
      </div>
    {:else if active.id === SECTIONS.FARM}
      <FarmSettings />
    {:else if active.id === SECTIONS.BUDGETS}
      <BudgetSettings />
    {:else if active.id === SECTIONS.PROFILES}
      <ProfileSettings />
    {:else if active.id === SECTIONS.SQUARE}
      <SettingsSection
        title={active.title}
        description={active.description}
        formId="square-settings"
      >
        {#snippet actions()}
          <Button variant="ghost" size="sm" onclick={() => modalManager.show(SquareInfoModal)}>
            <CircleHelpIcon />
            Setup help
          </Button>
        {/snippet}
        <QueryState
          query={getPrintRequestSquareSettings()}
          label="Square settings"
          pending={settingsPending}
        >
          {#snippet children(settings)}
            <SquareSettings squareSettings={settings} />
          {/snippet}
        </QueryState>
      </SettingsSection>
    {:else if active.id === SECTIONS.CLASSES}
      <SettingsSection
        title={active.title}
        description={active.description}
        formId="class-settings"
      >
        <QueryState query={getClassSettings()} label="class settings" pending={settingsPending}>
          {#snippet children(settings)}
            <ClassSettings classSettings={settings} />
          {/snippet}
        </QueryState>
      </SettingsSection>
    {:else if active.id === SECTIONS.CAR_BAY}
      {@const ratesQuery = getCarBayRates()}
      {@const policyQuery = getCarBayPolicy()}
      {@const availabilityQuery = getCarBayAvailability()}
      <SettingsSection
        title={active.title}
        description={active.description}
        formId="car-bay-settings"
      >
        <QueryState query={ratesQuery} label="car bay rates" pending={settingsPending}>
          {#snippet children(rates)}
            <QueryState query={policyQuery} label="car bay rules" pending={settingsPending}>
              {#snippet children(policy)}
                <QueryState
                  query={availabilityQuery}
                  label="car bay availability"
                  pending={settingsPending}
                >
                  {#snippet children(availability)}
                    <CarBaySettings {rates} {policy} {availability} />
                  {/snippet}
                </QueryState>
              {/snippet}
            </QueryState>
          {/snippet}
        </QueryState>
      </SettingsSection>
    {:else if active.id === SECTIONS.MEMBERS}
      <SettingsSection
        title={active.title}
        description={active.description}
        formId="member-square-settings"
      >
        <MemberSquareSettings />
      </SettingsSection>
    {:else if active.id === SECTIONS.KIOSK}
      <SettingsSection title={active.title} description={active.description}>
        <KioskSettings />
      </SettingsSection>
    {/if}
    {#if active.emailTemplates}
      <EmailTemplateSettings {...active.emailTemplates} />
    {/if}
  </div>
</div>
