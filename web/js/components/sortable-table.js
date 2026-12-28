import { Dom } from "../util/dom.js";
import { RankColor } from "../util/rank-color.js";

const el = Dom.el;

/**
 * columns: [{ key, label, title, group, cls, value(row), cell(row), cellTitle(row), cellClass(row),
 *             tint(row) -> 0..1 | null, dir: "asc" | "desc" (first-click direction), sortable,
 *             resetsSort: true to make the header a button that restores the original row order }]
 * options: { id, rows, defaultSort: { key, dir } | null, rowClass(row, originalIndex, isSorted),
 *            rowStyle(row) -> { cssProperty: value }, pinned(row) -> true to keep the row at the
 *            bottom, in its original order, whatever the sort, stickyName: true to freeze the
 *            "name" column while scrolling sideways instead of the first column }
 * Each table id remembers its sort while the page is open. The active sort header also
 * exposes a reset button that restores the original row order.
 */
export class SortableTable {
  static #sorts = new Map();

  static resetSort(id) { SortableTable.#sorts.set(id, null); }

  constructor(columns, options) {
    this.columns = columns;
    this.options = options;
    this.card = el("div", { class: options.stickyName ? "table-card sticky-name" : "table-card" });
    if (!SortableTable.#sorts.has(options.id)) SortableTable.#sorts.set(options.id, options.defaultSort || null);
  }

  get sort() { return SortableTable.#sorts.get(this.options.id); }
  set sort(value) { SortableTable.#sorts.set(this.options.id, value); }

  render() {
    this.#draw();
    return this.card;
  }

  #sortedRows() {
    const rows = this.options.rows.map((r, i) => [r, i]);
    const s = this.sort;
    const col = s && this.columns.find(c => c.key === s.key);
    if (!col) return rows;
    const sign = s.dir === "asc" ? 1 : -1;
    const pinned = this.options.pinned || (() => false);
    const sorted = rows.filter(([r]) => !pinned(r)).sort(([a, ia], [b, ib]) => {
      const va = col.value(a), vb = col.value(b);
      if (va < vb) return -sign;
      if (va > vb) return sign;
      return ia - ib;
    });
    return sorted.concat(rows.filter(([r]) => pinned(r)));
  }

  #onSort(col) {
    const s = this.sort;
    if (col.resetsSort) this.sort = null;
    else this.sort = s && s.key === col.key
      ? { key: col.key, dir: s.dir === "asc" ? "desc" : "asc" }
      : { key: col.key, dir: col.dir || "desc" };
    this.#draw();
    const btn = this.card.querySelector(`button[data-key="${CSS.escape(col.key)}"]`);
    if (btn) btn.focus();
  }

  #onResetSort(col) {
    this.sort = null;
    this.#draw();
    const btn = this.card.querySelector(`button[data-key="${CSS.escape(col.key)}"]`);
    if (btn) btn.focus();
  }

  /** Columns grouped under shared labels, and which column indexes start a new group. */
  #groups() {
    const starts = new Set();
    const spans = [];
    this.columns.forEach((c, i) => {
      const label = c.group || "";
      const last = spans[spans.length - 1];
      if (last && last.label === label) last.span++;
      else {
        spans.push({ label, span: 1 });
        if (i > 0) starts.add(i);
      }
    });
    return { starts, spans };
  }

  #draw() {
    const s = this.sort;
    const { starts, spans } = this.#groups();
    const classes = (...names) => names.filter(Boolean).join(" ") || null;

    const head = el("thead", {},
      spans.some(g => g.label) ? el("tr", { class: "groups" },
        spans.map(g => el("th", { colspan: g.span, scope: "colgroup" }, g.label))) : null,
      el("tr", { class: "cols" }, this.columns.map((c, i) => {
        const sorted = s && s.key === c.key;
        return el("th", {
          scope: "col", class: classes(c.cls, starts.has(i) && "group-start"), title: c.title || null,
          "aria-sort": sorted ? (s.dir === "asc" ? "ascending" : "descending") : null,
        }, c.sortable === false && !c.resetsSort ? c.label
          : el("span", { class: "sort-controls" },
            el("button", { class: c.resetsSort ? "sort reset" : "sort", type: "button", "data-key": c.key, onclick: () => this.#onSort(c) }, c.label),
            sorted ? el("button", {
              class: "sort-clear", type: "button", title: "Restore original order",
              "aria-label": "Reset table sort", onclick: () => this.#onResetSort(c),
            }, "Reset") : null));
      })));

    const body = el("tbody", { onclick: SortableTable.#openRow }, this.#sortedRows().map(([r, i]) => el("tr", {
      class: this.options.rowClass ? this.options.rowClass(r, i, !!s) : null,
      style: this.options.rowStyle ? this.options.rowStyle(r) : null,
    }, this.columns.map((c, ci) => {
      const t = c.tint ? c.tint(r) : null;
      return el("td", {
        class: classes(c.cls, starts.has(ci) && "group-start", t != null && "tint", c.cellClass && c.cellClass(r)),
        title: c.cellTitle ? c.cellTitle(r) : null,
        style: t != null ? { "--h": RankColor.hue(t) } : null,
      }, c.cell ? c.cell(r) : c.value(r));
    }))));

    this.card.replaceChildren(el("table", {}, head, body));
  }

  /** A click on a row whose first cell links to a team follows that link, so the whole row is the
   *  target. Clicks on the row's own links and buttons, or while selecting text, keep their job. */
  static #openRow(event) {
    if (event.target.closest("a, button, input, select") || String(getSelection())) return;
    const link = event.target.closest("tr")?.querySelector("td:first-child .team-link");
    if (link) location.hash = link.getAttribute("href");
  }
}
