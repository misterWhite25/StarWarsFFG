const { DialogV2 } = foundry.applications.api;

/** DialogV2 bridge for the system's existing dialog configurations. */
export class LegacyDialogV2 extends DialogV2 {
  constructor(config={}, options={}) {
    const content = document.createElement("div");
    content.innerHTML = config.content ?? "";
    const buttons = Object.entries(config.buttons ?? {})
      .filter(([, button]) => button.condition !== false)
      .map(([action, button]) => ({
        action,
        label: button.label ?? action,
        icon: LegacyDialogV2._iconClass(button.icon),
        default: config.default === action,
        callback: async (event, _button, dialog) => button.callback?.($(dialog.element), event),
      }));
    if (!buttons.length) buttons.push({ action: "close", label: game.i18n.localize("SWFFG.ButtonClose"), default: true });

    super({
      ...options,
      classes: [...new Set([...(options.classes ?? []).filter(c => !["theme-dark", "theme-light"].includes(c)), "ffg-dialog", "themed"])],
      window: {
        ...(options.window ?? {}),
        title: config.title ?? options.title ?? "",
      },
      position: {
        ...(options.position ?? {}),
        ...Object.fromEntries(["width", "height", "top", "left"]
          .filter(key => options[key] !== undefined)
          .map(key => [key, options[key]])),
      },
      content,
      buttons,
      form: {
        ...(options.form ?? {}),
        closeOnSubmit: true,
      },
      modal: options.modal ?? false,
    });
    this._legacyConfig = config;
  }

  static _iconClass(icon="") {
    return icon.match(/class=["']([^"']+)/)?.[1] ?? icon;
  }

  async _onRender(context, options) {
    await super._onRender(context, options);
    for (const button of this.element.querySelectorAll('button[data-action]')) {
      if (this._legacyConfig.buttons?.[button.dataset.action]?.disabled) button.disabled = true;
    }
    return this._legacyConfig.render?.($(this.element));
  }

  _onClose(options) {
    this._legacyConfig.close?.($(this.element));
    return super._onClose(options);
  }

  render(force={}, options={}) {
    if (typeof force === "boolean") return super.render({ ...options, force });
    return super.render(force ?? {});
  }
}
