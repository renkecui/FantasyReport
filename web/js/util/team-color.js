/**
 * Turns one theme color into the versions the site uses, for light and dark mode:
 *   fill: behind a team's name (light mode: a lighter version, dark mode: a darker one), so the
 *         page's text color is readable on it
 *   line: chart lines and win-chance bars on a card
 *   text: colored text on a card
 * The hue stays; only the lightness moves (in OKLCH, where equal steps look equal). style.css picks
 * the version for the mode in use ("Team colors"), so a change of the system setting needs no redraw.
 */
export class TeamColor {
  static #cache = new Map();

  /** The CSS custom properties for a theme color ("#rrggbb"). */
  static style(hex) {
    if (!TeamColor.#cache.has(hex)) {
      const { l, c, h } = TeamColor.#toOklch(hex);
      const at = lightness => TeamColor.#toHex(lightness, c, h);
      TeamColor.#cache.set(hex, {
        // Part of the original lightness is kept, so Navy and Sky (or Brown and Orange) stay apart.
        "--team-fill-light": at(0.62 + 0.28 * l), "--team-fill-dark": at(0.24 + 0.3 * l),
        "--team-line-light": at(Math.min(l, 0.64)), "--team-line-dark": at(Math.max(l, 0.62)),
        "--team-text-light": at(Math.min(l, 0.5)), "--team-text-dark": at(Math.max(l, 0.76)),
      });
    }
    return TeamColor.#cache.get(hex);
  }

  /** WCAG contrast ratio between two colors: 1 (same) to 21 (black on white). */
  static contrast(a, b) {
    const luminance = hex => {
      const [r, g, bl] = TeamColor.#toLinear(hex);
      return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
    };
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
  }

  static #toLinear(hex) {
    return [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map(v => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  }

  static #toOklch(hex) {
    const [r, g, b] = TeamColor.#toLinear(hex);
    const x = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
    const y = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
    const z = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    const A = 1.9779984951 * x - 2.428592205 * y + 0.4505937099 * z;
    const B = 0.0259040371 * x + 0.7827717662 * y - 0.808675766 * z;
    return { l: 0.2104542553 * x + 0.793617785 * y - 0.0040720468 * z, c: Math.hypot(A, B), h: Math.atan2(B, A) };
  }

  /** The nearest color a screen can show: the chroma is lowered until it fits. */
  static #toHex(l, c, h) {
    for (let chroma = c; ; chroma = Math.max(0, chroma - 0.002)) {
      const rgb = TeamColor.#toRgb(l, chroma * Math.cos(h), chroma * Math.sin(h));
      if (chroma > 0 && rgb.some(v => v < -0.0005 || v > 1.0005)) continue;
      return "#" + rgb.map(v => Math.min(1, Math.max(0, v)))
        .map(v => (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055))
        .map(v => Math.round(v * 255).toString(16).padStart(2, "0")).join("");
    }
  }

  static #toRgb(l, A, B) {
    const x = (l + 0.3963377774 * A + 0.2158037573 * B) ** 3;
    const y = (l - 0.1055613458 * A - 0.0638541728 * B) ** 3;
    const z = (l - 0.0894841775 * A - 1.291485548 * B) ** 3;
    return [4.0767416621 * x - 3.3077115913 * y + 0.2309699292 * z,
      -1.2684380046 * x + 2.6097574011 * y - 0.3413193965 * z,
      -0.0041960863 * x - 0.7034186147 * y + 1.707614701 * z];
  }
}
