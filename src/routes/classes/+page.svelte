<script lang="ts">
  import { Button } from '$lib/components/ui/button';
  import * as Card from '$lib/components/ui/card';
  import { Spinner } from '$lib/components/ui/spinner';
  import QueryState from '$lib/frontend/components/QueryState.svelte';
  import { getPublicCatalogs } from '$lib/remotes/endpoints/class.remote';
  import { SPACE_EMAIL } from '$lib/utils/space';

  const catalogsQuery = $derived(getPublicCatalogs());
</script>

<svelte:head>
  <title>Starforge Classes</title>
</svelte:head>

<QueryState query={catalogsQuery} label="classes">
  {#snippet pending()}
    <Spinner class="mx-auto mt-12 size-8" />
  {/snippet}
  {#snippet children(catalogs)}
    {#if catalogs.length === 0}
      <p class="rounded-lg border p-6 text-center text-sm text-muted-foreground">
        No classes are currently available.
      </p>
    {:else}
      <div class="grid gap-4 md:grid-cols-2">
        {#each catalogs as cls (cls.id)}
          <Card.Root size="sm" class="h-full">
            {#if cls.photoUrl}
              <img src={cls.photoUrl} alt={cls.name} class="h-36 w-full object-cover" />
            {/if}
            <Card.Header>
              <Card.Title>{cls.name}</Card.Title>
              <Card.Description class="line-clamp-2">{cls.description}</Card.Description>
            </Card.Header>
            <Card.Footer class="mt-auto">
              <Button variant="outline" size="sm" class="w-full" href="/classes/{cls.id}">
                View Details
              </Button>
            </Card.Footer>
          </Card.Root>
        {/each}
      </div>
      <p class="mt-4 rounded-lg border bg-muted/50 p-4 text-center text-sm">
        Looking for classes on other topics? Send us an email with your suggestion to
        <a href="mailto:{SPACE_EMAIL.CLASSES}" class="text-primary hover:underline">
          {SPACE_EMAIL.CLASSES}
        </a>!
      </p>
    {/if}
  {/snippet}
</QueryState>
