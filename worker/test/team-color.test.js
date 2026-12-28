// The website's team colors (web/js/util/team-color.js), tested here with the Worker's tests:
// every theme must stay readable in light and dark mode, with the colors style.css really uses.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { TeamColor } from "../../web/js/util/team-color.js";

const read = path => readFileSync(new URL(`../../web/${path}`, import.meta.url), "utf8");
const themes = [...JSON.parse(read("themes.json")), { name: "Fallback", color: "#94a3b8" }];
const css = read("style.css");
const darkAt = css.indexOf("@media (prefers-color-scheme: dark)");
const MODES = { light: css.slice(0, darkAt), dark: css.slice(darkAt) };
const page = (mode, name) => MODES[mode].match(new RegExp(`--${name}: (#[0-9a-f]{6})`))[1];

for (const mode of Object.keys(MODES)) {
  const of = (theme, role) => TeamColor.style(theme.color)[`--team-${role}-${mode}`];
  const check = (what, min, pair) => test(`${mode} mode: ${what} on every theme`, () => {
    for (const t of themes) {
      const [a, b] = pair(t), ratio = TeamColor.contrast(a, b);
      assert.ok(ratio >= min, `${t.name}: ${a} on ${b} is ${ratio.toFixed(2)}, needs ${min}`);
    }
  });
  check("text on the team's color is readable", 4.5, t => [page(mode, "text"), of(t, "fill")]);
  check("team-colored text on a card is readable", 4.5, t => [of(t, "text"), page(mode, "surface")]);
  check("chart lines stand out from the card", 3, t => [of(t, "line"), page(mode, "surface")]);
}

test("the light mode version is lighter than the dark mode one", () => {
  for (const t of themes) {
    const s = TeamColor.style(t.color);
    assert.ok(TeamColor.contrast(s["--team-fill-light"], "#000000") > TeamColor.contrast(s["--team-fill-dark"], "#000000"), t.name);
  }
});

test("no two themes end up with the same color", () => {
  for (const role of ["fill-light", "fill-dark", "line-light", "line-dark"]) {
    const colors = themes.map(t => TeamColor.style(t.color)[`--team-${role}`]);
    assert.equal(new Set(colors).size, colors.length, role);
  }
});
