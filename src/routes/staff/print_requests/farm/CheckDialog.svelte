<script lang="ts">
  import { Button } from '$lib/components/ui/button';
  import { Spinner } from '$lib/components/ui/spinner';
  import Modal from '$lib/frontend/components/Modal.svelte';
  import type { ModalProps } from '$lib/frontend/components/utils';
  import type { PrinterView } from '$lib/remotes/dtos/print-farm.dto';
  import { answerPrinterCheck } from '$lib/remotes/endpoints/farm.remote';
  import { getPlateQueue } from '$lib/remotes/endpoints/print-queue.remote';
  import QuestionIcon from '@lucide/svelte/icons/circle-question-mark';
  import { untrack } from 'svelte';
  import Camera from './Camera.svelte';
  import { ANSWER_RESULT, CHECK_DISPLAY, PARTIAL_ANSWERS, type CheckAnswer } from './check-display';
  import ChoiceList from './ChoiceList.svelte';
  import { farmCommands } from './farm-commands.svelte';
  import { printerNote } from './farm-display';
  import { Farm } from './farm.svelte';
  import { GramsEditor } from './grams-editor.svelte';
  import GramsLines from './GramsLines.svelte';
  import PlatePicture from './PlatePicture.svelte';
  import PrinterMarks from './PrinterMarks.svelte';

  type Props = ModalProps & { printerId: string };

  let { printerId, onClose }: Props = $props();

  const farm = new Farm();
  const printer = $derived(farm.printer(printerId));
  // The question stays the same while the dialog is open, also after a different person answers it.
  const check = untrack(() => printer?.checks.at(0));
  const editor = new GramsEditor(check?.job?.filaments ?? [], check?.use ?? []);
  const possible = $derived(
    printer?.checks.find(
      (candidate) =>
        candidate.reason === check?.reason && +candidate.raisedDate === +check.raisedDate,
    )?.answers ?? [],
  );
  const { question, answers } = $derived(CHECK_DISPLAY[check?.reason ?? 'start_up']);
  const only = $derived(answers.length === 1 ? answers[0] : undefined);
  const busy = $derived(farmCommands.isBusy(printerId));

  let choice = $state<CheckAnswer>();

  const asksGrams = $derived(
    check?.reason === 'print_unknown' && !!choice && PARTIAL_ANSWERS.includes(choice),
  );

  async function answer(value: CheckAnswer) {
    const use = asksGrams && editor.changes.length > 0 ? editor.changes : undefined;
    const answered = await farmCommands.run(printerId, () =>
      answerPrinterCheck({ printerId, check: check!.reason, answer: value, use }).updates(
        getPlateQueue(),
      ),
    );
    if (answered) onClose();
  }

  const heading = (view: PrinterView) => check?.job?.plateName ?? view.print?.name ?? question;
</script>

<Modal title={printer?.name ?? printerId} icon={QuestionIcon} {onClose}>
  {#snippet headerActions()}
    {#if printer}<PrinterMarks {printer} />{/if}
  {/snippet}
  {#if printer && check}
    <Camera {printer} class="rounded-md" />
    <div class="mt-4 flex items-center gap-3 text-sm">
      {#if check.job || printer.print}
        <PlatePicture url={check.job?.pictureUrl} class="size-14" />
      {/if}
      <div class="min-w-0 flex-1">
        <p class="truncate font-semibold">{heading(printer)}</p>
        <p class="text-muted-foreground">{printerNote(printer)}</p>
      </div>
    </div>
    {#if !only}
      <h3 class="mt-4 mb-2 text-base font-semibold">{question}</h3>
      <ChoiceList
        label={question}
        choices={answers.map((item) => ({ ...item, disabled: !possible.includes(item.value) }))}
        bind:value={choice}
      >
        {#snippet detail(value)}
          {#if check.job && ANSWER_RESULT[value]}
            <span class="text-xs text-muted-foreground">{ANSWER_RESULT[value]}</span>
          {/if}
        {/snippet}
      </ChoiceList>
      {#if asksGrams}<div class="mt-3"><GramsLines {editor} /></div>{/if}
    {/if}
  {:else}
    <p class="p-8 text-center text-sm text-muted-foreground">No question</p>
  {/if}
  {#snippet footer()}
    <Button variant="outline" onclick={() => onClose()}>Cancel</Button>
    {#if only}
      <Button disabled={busy || !possible.includes(only.value)} onclick={() => answer(only.value)}
        >{#if busy}<Spinner />{/if}{only.label}</Button
      >
    {:else}
      <Button
        disabled={!choice || !possible.includes(choice) || busy}
        onclick={() => answer(choice!)}
        >{#if busy}<Spinner />{/if}Save</Button
      >
    {/if}
  {/snippet}
</Modal>
