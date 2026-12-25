import { SYSTEM_PATH } from "./system-id.mjs";
import { FormApplicationV2 } from "./applications/form-application-v2.js";
import { deleteDataField } from "./compatibility/data-operators.js";
/**
 * A specialized form used to pop out the editor.
 * @extends {FormApplication}
 */

import ModifierHelpers from "./helpers/modifiers.js";
export default class PopoutModifiers extends FormApplicationV2 {
  /** @override */
  static get defaultOptions() {
    return foundry.utils.mergeObject(super.defaultOptions, {
      classes: ["starwarsffg", "sheet", "ffg-modifier-editor"],
      title: game.i18n.localize("SWFFG.UI.Root.ModifierEditor"),
      template: `${SYSTEM_PATH}/templates/items/dialogs/ffg-popout-modifiers.html`,
      closeOnSubmit: false,
      submitOnChange: true,
      resizable: true,
      width: 320,
      height: 320,
    });
  }

  /**
   * Return a reference to the target attribute
   * @type {String}
   */
  get attribute() {
    return this.options.name;
  }

  /** @override */
  getData() {
    const data = {
      data: this.object.system,
      modTypeSelected: "all",
      modifierTypes: CONFIG.FFG.allowableModifierTypes,
      modifierChoices: CONFIG.FFG.allowableModifierChoices,
    };

    if (this.object.isUpgrade) {
      data.data = this.object.parent.system.upgrades[this.object.keyname];
    } else if (this.object.isTalent) {
      data.data = this.object.parent.system.talents[this.object.keyname];
    }

    data.FFG = CONFIG.FFG;
    data.cssClass = "editable popout-modifiers-window attributes";

    // Return data
    return data;
  }

  /* -------------------------------------------- */

  /** @override */
  activateListeners(html) {
    super.activateListeners(html);

    if (!this.options.editable) return;

    const root = html.find('.attributes');
    root.on('change', '.modtype', ({currentTarget}) => {
      const row = currentTarget.closest('.attribute');
      const select = row.querySelector('select.mod');
      select.replaceChildren(...Object.values(CONFIG.FFG.allowableModifierChoices[currentTarget.value] ?? {})
        .map(choice => new Option(game.i18n.localize(choice.label), choice.value)));
      const value = row.querySelector('.modvalue');
      const type = currentTarget.value === 'Career Skill' ? 'checkbox' : 'number';
      if (value.type !== type) {
        value.type = type;
        if (type === 'checkbox') value.checked = false;
        else value.value = '0';
      }
    });
    root.on('click', '.attribute-control', event => {
      event.preventDefault();
      const data = this._getSubmitData();
      if (event.currentTarget.dataset.action === 'create') {
        const key = 'data.attributes.attr' + foundry.utils.randomID();
        Object.assign(data, {
          [key + '.modtype']: 'Skill Rank',
          [key + '.mod']: Object.values(CONFIG.FFG.allowableModifierChoices['Skill Rank'])[0].value,
          [key + '.value']: 0,
        });
      } else {
        const prefix = 'data.attributes.' + event.currentTarget.closest('.attribute').dataset.attribute + '.';
        for (const key of Object.keys(data)) if (key.startsWith(prefix)) delete data[key];
      }
      return this._updateObject(event, data);
    });
  }

  /* -------------------------------------------- */

  /** @override */
  async _updateObject(event, initialFormData) {
    const source = this.object.isUpgrade ? this.object.parent.system.upgrades[this.object.keyname]
      : this.object.isTalent ? this.object.parent.system.talents[this.object.keyname] : this.object.system;
    if (this.object.isTalent && (source.pack || game.items.get(source.itemId))) {
      ui.notifications.error(game.i18n.localize('SWFFG.Notifications.TalentEditGlobally'));
      return;
    }
    const input = foundry.utils.expandObject(initialFormData)?.data?.attributes ?? {};
    const attributes = Object.fromEntries(Object.entries(source.attributes ?? {}).filter(([, attr]) => attr?.exclude));
    for (const [fieldKey, {key = fieldKey, modtype, mod, value}] of Object.entries(input)) {
      const name = String(key ?? fieldKey).trim();
      if (!name || /[\s.]/.test(name)) {
        ui.notifications.error(game.i18n.localize('SWFFG.UI.Root.InvalidAttributeKey'));
        return;
      }
      if (!modtype || !mod) continue;
      attributes[name] = {modtype, mod, value: modtype === 'Career Skill' ? Boolean(value) : Number(value ?? 0)};
    }

    if (!this.object.isUpgrade && !this.object.isTalent) {
      await ModifierHelpers.applyActiveEffectOnUpdate(this.object, {data: {attributes}});
    }
    for (const key of Object.keys(source.attributes ?? {})) {
      if (!Object.hasOwn(attributes, key)) attributes[key] = deleteDataField();
    }
    const target = this.object.parent && (this.object.isUpgrade || this.object.isTalent) ? this.object.parent : this.object;
    const field = this.object.isUpgrade ? 'system.upgrades.' + this.object.keyname + '.attributes'
      : this.object.isTalent ? 'system.talents.' + this.object.keyname + '.attributes' : 'system.attributes';
    await target.update({[field]: attributes});
    if (this.rendered) await this.render(false);
  }
}
