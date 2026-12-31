import { KanbanDrag } from '$lib/frontend/kanban-drag.svelte';
import type { FarmJobView } from '$lib/remotes/dtos/print-farm.dto';

type Move = (jobId: string, afterJobId: string | null) => Promise<void>;

/** The job that comes before `jobId` when it takes the place of `targetId`. */
export function jobBefore(order: string[], jobId: string, targetId: string) {
  const place = order.indexOf(targetId);
  return place === 0 ? null : order.filter((id) => id !== jobId)[place - 1];
}

/** Moves a plate in the queue with the mouse, a finger or the keyboard. Each row is a drop target. */
export class QueueDrag {
  readonly transport: KanbanDrag<string>;
  keyboardId = $state<string | null>(null);
  private destinationId = $state<string | null>(null);

  /** `order` has the full queue, and `shown` has the rows on the page. */
  constructor(
    private readonly order: () => string[],
    private readonly shown: () => string[],
    private readonly move: Move,
  ) {
    this.transport = new KanbanDrag(order, (jobId, targetId) => this.drop(jobId, targetId));
  }

  get announcement() {
    if (!this.destinationId) return '';
    const order = this.order();
    return `Position ${order.indexOf(this.destinationId) + 1} of ${order.length}`;
  }

  private async drop(jobId: string, targetId: string) {
    const order = this.order();
    if (!order.includes(jobId) || !order.includes(targetId)) return;
    await this.move(jobId, jobBefore(order, jobId, targetId));
  }

  toggle(jobId: string) {
    if (this.keyboardId !== jobId) {
      this.keyboardId = this.destinationId = jobId;
      return;
    }
    if (this.destinationId && this.destinationId !== jobId)
      void this.drop(jobId, this.destinationId);
    this.cancel();
  }

  cancel() {
    this.keyboardId = this.destinationId = null;
  }

  key(event: KeyboardEvent) {
    if (!this.keyboardId || !this.destinationId) return;
    const shown = this.shown();
    const index = shown.indexOf(this.destinationId);
    const places: Record<string, number> = {
      ArrowUp: Math.max(0, index - 1),
      ArrowDown: Math.min(shown.length - 1, index + 1),
      Home: 0,
      End: shown.length - 1,
    };
    if (event.key === 'Escape') this.cancel();
    else if (event.key in places) this.destinationId = shown[places[event.key]];
    else return;
    event.preventDefault();
  }

  /** The attributes of a row that takes a drop. */
  target({ id }: FarmJobView) {
    const order = this.order();
    if (!order.includes(id)) return {};
    const { transport } = this;
    const from = this.keyboardId ?? transport.draggedId;
    const to = this.destinationId ?? transport.overColumn;
    const isTarget = from !== null && to === id && from !== id;
    const movesUp = from !== null && order.indexOf(from) > order.indexOf(id);
    return {
      'data-column-id': id,
      'data-drop': isTarget ? (movesUp ? 'before' : 'after') : undefined,
      'data-picked': from === id || undefined,
      ondragover: (event: DragEvent) => transport.dragOver(event, id),
      ondragleave: (event: DragEvent) => transport.dragLeave(event),
      ondrop: (event: DragEvent) => transport.drop(event, id),
    };
  }
}
