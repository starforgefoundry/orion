import {
  getMaterialTypeOrder,
  setMaterialTypeOrder,
} from '$lib/remotes/endpoints/print-materials.remote';
import { byTypeOrder } from '$lib/utils/print-materials';
import { toast } from 'svelte-sonner';

export const MOVE = { UP: -1, DOWN: 1 } as const;

/** Reorders the material types customers see, by dragging or by the up and down buttons. */
export class TypeOrderEditor {
  dragging = $state<string | null>(null);
  saving = $state(false);

  #inUse: string[];
  #saved = getMaterialTypeOrder();
  #edited = $state<string[] | null>(null);

  constructor(inUse: string[]) {
    this.#inUse = inUse;
  }

  get loading() {
    return this.#saved.loading;
  }

  get error() {
    return this.#saved.error;
  }

  get types(): string[] {
    return this.#edited ?? this.#inUse.toSorted(byTypeOrder(this.#savedTypes));
  }

  canMove(type: string, step: number) {
    const target = this.types.indexOf(type) + step;
    return target >= 0 && target < this.types.length;
  }

  move(type: string, step: number) {
    if (this.canMove(type, step)) this.place(type, this.types.indexOf(type) + step);
  }

  startDrag(type: string) {
    this.dragging = type;
  }

  dragOver(target: string) {
    if (this.dragging && this.dragging !== target) {
      this.place(this.dragging, this.types.indexOf(target));
    }
  }

  endDrag() {
    this.dragging = null;
  }

  async save() {
    this.saving = true;
    try {
      // Types with no material right now keep their place for when one is added back.
      const unused = this.#savedTypes.filter((type) => !this.types.includes(type));
      await setMaterialTypeOrder({ types: [...this.types, ...unused] });
      toast.success('Type order saved');
      return true;
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to save the type order');
      return false;
    } finally {
      this.saving = false;
    }
  }

  private place(type: string, index: number) {
    const types = this.types.filter((entry) => entry !== type);
    types.splice(index, 0, type);
    this.#edited = types;
  }

  get #savedTypes() {
    return this.#saved.current?.types ?? [];
  }
}
