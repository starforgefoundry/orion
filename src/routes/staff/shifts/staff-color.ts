const HEX_COLOR = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i;
const MAX_CHANNEL = 255;
/** Colors brighter than this get dark text. */
const LIGHT_COLOR_LUMINANCE = 0.6;
const DARK_TEXT = 'oklch(0.2 0 0)';
const LIGHT_TEXT = 'oklch(0.99 0 0)';

// Rec. 709 weights for how bright red, green and blue look.
const RED_WEIGHT = 0.2126;
const GREEN_WEIGHT = 0.7152;
const BLUE_WEIGHT = 0.0722;

/** A text color that is easy to read on a `#rrggbb` background. */
export function readableTextColor(background: string) {
  const match = HEX_COLOR.exec(background);
  if (!match) return DARK_TEXT;
  const [red, green, blue] = match.slice(1).map((channel) => parseInt(channel, 16) / MAX_CHANNEL);
  const luminance = RED_WEIGHT * red + GREEN_WEIGHT * green + BLUE_WEIGHT * blue;
  return luminance > LIGHT_COLOR_LUMINANCE ? DARK_TEXT : LIGHT_TEXT;
}
