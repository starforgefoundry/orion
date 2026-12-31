<script lang="ts">
  import { afterNavigate } from '$app/navigation';
  import { page } from '$app/state';
  import logo from '$lib/assets/orion-logo.svg';
  import * as Avatar from '$lib/components/ui/avatar';
  import * as DropdownMenu from '$lib/components/ui/dropdown-menu';
  import * as Sidebar from '$lib/components/ui/sidebar';
  import { useSidebar } from '$lib/components/ui/sidebar';
  import { getFarmSettings } from '$lib/remotes/endpoints/farm-settings.remote';
  import IconButton from '$lib/frontend/components/IconButton.svelte';
  import { currentUser } from './current-user.svelte';
  import { StaffNav, type NavArea } from './staff-nav.svelte';
  import { signOut } from '@auth/sveltekit/client';
  import ArchiveIcon from '@lucide/svelte/icons/archive';
  import LogOutIcon from '@lucide/svelte/icons/log-out';
  import GraduationCapIcon from '@lucide/svelte/icons/graduation-cap';
  import ChevronRightIcon from '@lucide/svelte/icons/chevron-right';
  import ConciergeBellIcon from '@lucide/svelte/icons/concierge-bell';
  import CarIcon from '@lucide/svelte/icons/car';
  import ClockIcon from '@lucide/svelte/icons/clock';
  import IdCardIcon from '@lucide/svelte/icons/id-card';
  import PrinterIcon from '@lucide/svelte/icons/printer-3d';
  import SettingsIcon from '@lucide/svelte/icons/settings';

  const SETTINGS_HREF = '/staff/settings';

  const farmEnabled = $derived(getFarmSettings().current?.enabled ?? false);

  const navAreas = $derived<NavArea[]>([
    {
      title: 'Space',
      icon: ClockIcon,
      pages: [
        { href: '/staff/hours', title: 'Hours' },
        { href: '/staff/shifts', title: 'Staff Shifts' },
      ],
    },
    {
      title: '3D Prints',
      icon: PrinterIcon,
      pages: [
        { href: '/staff/print_requests/queue', title: 'Request Queue' },
        ...(farmEnabled ? [{ href: '/staff/print_requests/farm', title: 'Farm' }] : []),
        { href: '/staff/print_requests/materials', title: 'Print Materials' },
        ...(farmEnabled ? [] : [{ href: '/staff/print_requests/scan', title: 'Scan AMS' }]),
      ],
    },
    {
      title: 'Classes',
      icon: GraduationCapIcon,
      pages: [
        { href: '/staff/classes/calendar', title: 'Calendar' },
        { href: '/staff/classes/catalog', title: 'Catalog' },
      ],
    },
    {
      title: 'Services',
      icon: ConciergeBellIcon,
      pages: [
        { href: '/staff/services/queue', title: 'Request Queue' },
        { href: '/staff/services/catalog', title: 'Catalog' },
      ],
    },
    {
      title: 'Car Bay',
      icon: CarIcon,
      pages: [{ href: '/staff/car_bay', title: 'Bookings' }],
    },
    {
      title: 'Inventory',
      icon: ArchiveIcon,
      pages: [
        { href: '/staff/inventory/items', title: 'Items' },
        { href: '/staff/inventory/purchase', title: 'Purchase List' },
      ],
    },
    {
      title: 'People',
      icon: IdCardIcon,
      pages: [
        { href: '/staff/members', title: 'Members' },
        { href: '/staff/visits', title: 'Visits' },
        { href: '/staff/waivers', title: 'Waivers' },
        { href: '/staff/organizations', title: 'Organizations' },
      ],
    },
  ]);

  const sidebar = useSidebar();
  const user = currentUser();
  const nav = new StaffNav(
    () => navAreas,
    () => page.url.pathname,
  );
  const iconOnly = $derived(sidebar.state === 'collapsed' && !sidebar.isMobile);

  // The farm page joins its area after the first navigation, when the settings arrive.
  $effect(() => {
    if (farmEnabled) nav.expandActiveArea();
  });

  afterNavigate(() => {
    sidebar.setOpenMobile(false);
    nav.expandActiveArea();
  });

  function initials(name: string) {
    return name
      .split(' ')
      .map((part) => part.at(0) ?? '')
      .join('')
      .slice(0, 2)
      .toUpperCase();
  }
</script>

<Sidebar.Root collapsible="icon">
  <Sidebar.Header class="flex-row items-center justify-between gap-2 px-3 py-3">
    <a href="/staff/print_requests/queue" class="group-data-[collapsible=icon]:hidden">
      <img src={logo} alt="Orion" class="h-8" />
    </a>
    <Sidebar.Trigger class="max-md:hidden" />
  </Sidebar.Header>
  <Sidebar.Content>
    <Sidebar.Group>
      <Sidebar.Menu>
        {#each nav.areas as area (area.title)}
          <Sidebar.MenuItem>
            {#if iconOnly}
              <DropdownMenu.Root>
                <DropdownMenu.Trigger>
                  {#snippet child({ props })}
                    <Sidebar.MenuButton
                      {...props}
                      isActive={nav.isAreaActive(area)}
                      tooltipContent={area.title}
                    >
                      <area.icon />
                      <span>{area.title}</span>
                    </Sidebar.MenuButton>
                  {/snippet}
                </DropdownMenu.Trigger>
                <DropdownMenu.Content side="right" class="min-w-40">
                  <DropdownMenu.Label>{area.title}</DropdownMenu.Label>
                  {#each area.pages as navPage (navPage.href)}
                    <DropdownMenu.Item>
                      {#snippet child({ props })}
                        <a href={navPage.href} {...props}>{navPage.title}</a>
                      {/snippet}
                    </DropdownMenu.Item>
                  {/each}
                </DropdownMenu.Content>
              </DropdownMenu.Root>
            {:else}
              <Sidebar.MenuButton
                isActive={nav.isAreaActive(area) && !nav.isExpanded(area)}
                aria-expanded={nav.isExpanded(area)}
                onclick={() => nav.toggle(area)}
              >
                <area.icon />
                <span>{area.title}</span>
                <ChevronRightIcon
                  class={['ml-auto transition-transform', nav.isExpanded(area) && 'rotate-90']}
                />
              </Sidebar.MenuButton>
              {#if nav.isExpanded(area)}
                <Sidebar.MenuSub>
                  {#each area.pages as navPage (navPage.href)}
                    <Sidebar.MenuSubItem>
                      <Sidebar.MenuSubButton isActive={nav.isPageActive(navPage)}>
                        {#snippet child({ props })}
                          <a href={navPage.href} {...props}>
                            <span>{navPage.title}</span>
                          </a>
                        {/snippet}
                      </Sidebar.MenuSubButton>
                    </Sidebar.MenuSubItem>
                  {/each}
                </Sidebar.MenuSub>
              {/if}
            {/if}
          </Sidebar.MenuItem>
        {/each}
      </Sidebar.Menu>
    </Sidebar.Group>
  </Sidebar.Content>
  <Sidebar.Footer>
    <Sidebar.Menu>
      <Sidebar.MenuItem>
        <Sidebar.MenuButton
          isActive={page.url.pathname.startsWith(SETTINGS_HREF)}
          tooltipContent="Settings"
        >
          {#snippet child({ props })}
            <a href={SETTINGS_HREF} {...props}>
              <SettingsIcon />
              <span>Settings</span>
            </a>
          {/snippet}
        </Sidebar.MenuButton>
      </Sidebar.MenuItem>
      <Sidebar.MenuItem>
        <div class="flex items-center gap-2 rounded-md p-2 group-data-[collapsible=icon]:p-0">
          <Avatar.Root class="size-8 rounded-md">
            <Avatar.Image src={user?.picture} alt={user?.name} />
            <Avatar.Fallback class="rounded-md">{initials(user?.name ?? 'SF')}</Avatar.Fallback>
          </Avatar.Root>
          <div
            class="grid min-w-0 flex-1 text-left text-sm leading-tight group-data-[collapsible=icon]:hidden"
          >
            <span class="truncate font-medium">{user?.name}</span>
            <span class="truncate text-xs text-muted-foreground">{user?.email}</span>
          </div>
          <IconButton
            icon={LogOutIcon}
            aria-label="Sign out"
            class="group-data-[collapsible=icon]:hidden"
            onclick={() => signOut()}
          />
        </div>
      </Sidebar.MenuItem>
    </Sidebar.Menu>
  </Sidebar.Footer>
  <Sidebar.Rail />
</Sidebar.Root>
