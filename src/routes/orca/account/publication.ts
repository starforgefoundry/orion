import type { components } from '$lib/server/farm/plugin-api';
import type { SelectedPreset } from '../bridge';

/** Orion makes the name and the identifiers of a hosted preset, and the plugin sets the connection. */
const NOT_SETTINGS = new Set([
  'type',
  'name',
  'from',
  'instantiation',
  'inherits',
  'version',
  'setting_id',
  'user_id',
  'base_id',
  'updated_time',
  'is_custom_defined',
  'printer_settings_id',
  'print_settings_id',
  'filament_settings_id',
  'printer_agent',
  'print_host',
  'bbl_use_printhost',
]);

export function publication(
  { kind, content }: SelectedPreset,
  printer_model: string,
): components['schemas']['PublishPreset'] {
  const settings = Object.entries(content!).filter(([name]) => !NOT_SETTINGS.has(name));
  return {
    kind,
    printer_model,
    inherits: content!.inherits as string,
    settings: Object.fromEntries(settings),
  };
}
