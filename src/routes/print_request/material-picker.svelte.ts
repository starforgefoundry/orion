import type { PublicPrintMaterialDto } from '$lib/remotes/dtos/settings.dto';
import { groupMaterials } from './material-groups';

/** The value a part holds while it uses the project's material. */
export const SAME_AS_PROJECT = '';

type MaterialPickerOptions = {
  materials: () => PublicPrintMaterialDto[];
  typeOrder: () => string[];
  value: () => string;
  onChange: (id: string) => void;
  /** Set when picking for a single part, which can fall back to the project's material. */
  projectMaterial: () => string | undefined;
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

  readonly selected = $derived.by(() => this.#find(this.#options.value()));

  readonly isPart = $derived.by(() => this.#options.projectMaterial() !== undefined);

  readonly projectMaterial = $derived.by(() => this.#find(this.#options.projectMaterial()));

  readonly followsProject = $derived.by(
    () => this.isPart && this.#options.value() === SAME_AS_PROJECT,
  );

  /** What will be printed: the part's own pick, or the project's when it follows it. */
  readonly effective = $derived(this.followsProject ? this.projectMaterial : this.selected);

  setOpen(open: boolean) {
    this.open = open;
    if (open) this.activeGroup = this.effective?.materialType ?? this.groups[0]?.label ?? '';
  }

  isSelected(material: PublicPrintMaterialDto) {
    return material.id === this.selected?.id;
  }

  choose(material: PublicPrintMaterialDto) {
    this.#select(material.id);
  }

  useProjectMaterial() {
    this.#select(SAME_AS_PROJECT);
  }

  /** Lands keyboard focus on the current choice instead of the first chip, which reads as selected. */
  focusSelected(event: Event) {
    event.preventDefault();
    const chosen = this.content?.querySelector<HTMLElement>('[aria-pressed="true"]');
    const tab = this.content?.querySelector<HTMLElement>('[role="tab"][data-state="active"]');
    (chosen ?? tab ?? this.content)?.focus();
  }

  #select(id: string) {
    this.#options.onChange(id);
    this.open = false;
  }

  #find(id: string | undefined) {
    return this.#options.materials().find((material) => material.id === id);
  }
}
