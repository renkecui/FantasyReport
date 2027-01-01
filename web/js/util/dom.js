/** Builds DOM elements in one call. */
export class Dom {
  /** Dom.el("td", { class: "x", title: "y", onclick: fn, style: { "--h": 120 } }, child, "text", ...) */
  static el(tag, attrs, ...children) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === "style") for (const [p, val] of Object.entries(v)) node.style.setProperty(p, val);
      else if (k.startsWith("on")) node.addEventListener(k.slice(2), v);
      else node.setAttribute(k, v === true ? "" : v);
    }
    for (const c of children.flat()) {
      if (c == null || c === false) continue;
      node.append(c instanceof Node ? c : String(c));
    }
    return node;
  }

  /** Run redraw(), which replaces what's in `container`, and put keyboard focus back on the control
   *  that had it. Controls are matched by their "data-focus-key" (and their order, if several share
   *  one). If the control is now disabled (a week arrow at the last week), focus goes to another
   *  button beside it. */
  static keepFocus(container, redraw) {
    const focused = container.contains(document.activeElement) ? document.activeElement : null;
    const key = focused?.dataset.focusKey;
    const matches = () => [...container.querySelectorAll("[data-focus-key]")].filter(n => n.dataset.focusKey === key);
    const index = key ? matches().indexOf(focused) : -1;
    redraw();
    if (index < 0) return;
    const control = matches()[index];
    const target = control?.disabled ? control.parentElement.querySelector("button:not(:disabled)") : control;
    target?.focus({ preventScroll: true });
  }

  /** Close every open dialog (they sit on <body>, so replacing the page doesn't remove them). */
  static closeDialogs() {
    document.querySelectorAll("dialog[open]").forEach(dialog => dialog.close());
  }
}
