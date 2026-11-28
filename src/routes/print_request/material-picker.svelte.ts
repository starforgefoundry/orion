import type { PublicPrintMaterialDto } from '$lib/remotes/dtos/settings.dto';
import { groupMaterials } from './material-groups';

type MaterialPickerOptions = {
  materials: () => PublicPrintMaterialDto[];
  typeOrder: () => string[];
  value: () => string;
  onChange: (id: string) => void;
};

export class MaterialPickerState {
  open = $state(false);
  activeGroup = $state('');
  content = $state<HTMLElement | null>(null);

  #options: MaterialPickerOptions;

  constructor(options: MaterialPickerOptions) {
    this.#options = options;
  }

  readonly groups = $derived.by(() =>
    groupMaterials(this.#options.materials(), this.#options.typeOrder()),
  );

  readonly selected = $derived.by(() =>
    this.#options.materials().find((material) => material.id === this.#options.value()),
  );

  readonly selectedGroup = $derived(this.selected?.materialType);

  setOpen(open: boolean) {
    this.open = open;
    if (open) this.activeGroup = this.selectedGroup ?? this.groups[0]?.label ?? '';
  }

  isSelected(material: PublicPrintMaterialDto) {
    return material.id === this.selected?.id;
  }

  choose(material: PublicPrintMaterialDto) {
    this.#options.onChange(material.id);
    this.open = false;
  }

  /** Lands keyboard focus on the current choice instead of the first chip, which reads as selected. */
  focusSelected(event: Event) {
    event.preventDefault();
    const chip = this.content?.querySelector<HTMLElement>('[aria-pressed="true"]');
    const tab = this.content?.querySelector<HTMLElement>('[role="tab"][data-state="active"]');
    (chip ?? tab ?? this.content)?.focus();
  }
}
