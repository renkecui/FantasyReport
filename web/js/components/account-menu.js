import { ThemeDialog } from "./theme-dialog.js";
import { Widgets } from "./widgets.js";
import { ApiClient } from "../state/api-client.js";
import { Session } from "../state/session.js";
import { Dom } from "../util/dom.js";

const el = Dom.el;

/**
 * The header's account area: your team's button, opening a menu with "My team", "Team theme…" and
 * "Log out / switch team" (empty when logged out). Logging out brings back the login screen, where
 * anyone can log in as another team.
 *
 * A plain button and menu rather than <details>/<summary>, which members couldn't open on their
 * phones (so there was no way to log out and switch teams there).
 */
export class AccountMenu {
  constructor(container, onChange) {
    this.container = container;
    this.onChange = onChange;
    this.outside = e => { if (this.root && !this.root.contains(e.target)) this.close(false); };
  }

  render() {
    this.close(false);
    const session = Session.instance();
    if (!ApiClient.instance().enabled || !session.loggedIn) {
      this.root = null;
      this.container.replaceChildren();
      return;
    }
    this.button = el("button", {
      type: "button", class: "account-button", style: Widgets.teamStyle(session.team), "aria-haspopup": "menu", "aria-expanded": "false",
      "aria-controls": "account-menu-list", "aria-label": `Logged in as ${session.team}. Account menu`,
      onclick: () => (this.isOpen ? this.close() : this.open()),
    }, el("span", { class: "account-name" }, session.team),
      el("span", { class: "account-caret", "aria-hidden": "true" }, "▾"));

    const item = (tag, label, attrs, action) => el(tag, {
      ...attrs, role: "menuitem", tabindex: "-1",
      onclick: e => { this.close(false); action?.(e); },
    }, label);
    this.menu = el("div", {
      id: "account-menu-list", class: "menu", role: "menu", hidden: true,
      "aria-label": `${session.team}`, onkeydown: e => this.#onKey(e),
    },
      item("a", "My team", { href: Widgets.teamHref(session.team) }),
      item("button", "Team theme…", { type: "button" }, () => new ThemeDialog(this.onChange).open()),
      item("button", "Log out / switch team", { type: "button", class: "logout" }, () => {
        session.logout();
        this.onChange();
      }));

    this.root = el("div", { class: "account-menu" }, this.button, this.menu);
    this.container.replaceChildren(this.root);
  }

  get isOpen() { return Boolean(this.menu && !this.menu.hidden); }

  get #items() { return [...this.menu.querySelectorAll('[role="menuitem"]')]; }

  open() {
    this.menu.hidden = false;
    this.button.setAttribute("aria-expanded", "true");
    this.#items[0]?.focus();
    document.addEventListener("pointerdown", this.outside);
  }

  close(focusButton = true) {
    document.removeEventListener("pointerdown", this.outside);
    if (!this.isOpen) return;
    this.menu.hidden = true;
    this.button.setAttribute("aria-expanded", "false");
    if (focusButton) this.button.focus();
  }

  #onKey(e) {
    const items = this.#items;
    const i = items.indexOf(document.activeElement);
    const moves = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: items.length - 1 };
    if (e.key in moves) {
      e.preventDefault();
      items[(moves[e.key] + items.length) % items.length].focus();
    } else if (e.key === "Escape") {
      e.preventDefault();
      this.close();
    } else if (e.key === "Tab") {
      this.close(false);
    }
  }
}
