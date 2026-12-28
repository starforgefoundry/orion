import type { FarmMaterial, JobFilament } from '$lib/remotes/dtos/print-farm.dto';

type Use = { filamentIndex: number; milligrams: number };
type Line = Use & { material: FarmMaterial; before: number };

/** The weights of a print. Only the lines that staff change go to the server. */
export class GramsEditor {
  lines = $state<Line[]>([]);

  constructor(filaments: JobFilament[], use: Use[]) {
    this.lines = use.flatMap(({ filamentIndex, milligrams }) => {
      const filament = filaments.find((candidate) => candidate.filamentIndex === filamentIndex);
      return filament
        ? [{ filamentIndex, milligrams, before: milligrams, material: filament.material }]
        : [];
    });
  }

  get changes(): Use[] {
    return this.lines
      .filter((line) => line.milligrams !== line.before)
      .map(({ filamentIndex, milligrams }) => ({ filamentIndex, milligrams }));
  }
}
