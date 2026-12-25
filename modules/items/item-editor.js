import { SYSTEM_PATH } from "../system-id.mjs";
import {kitDescription} from '../helpers/equipment-kits.mjs';
import {modifierChoicesForSkills} from '../helpers/item-view-data.mjs';
import { FormApplicationV2 } from "../applications/form-application-v2.js";
import { deleteDataField } from "../compatibility/data-operators.js";
import EffectHelpers from "../helpers/effects.js";
import ItemHelpers from "../helpers/item-helpers.js";
import ModifierHelpers from "../helpers/modifiers.js";

export class itemEditor extends FormApplicationV2  {
  /*
  Known issues:
    - The title of the editor doesn't get updated when you update the name
    - Modification descriptions are rendered in an input field, not a rich text editor. I can't figure out how to get them to work in RTEs
    - Qualities added from an attachment do not get totaled if they are also already present on the weapon (e.g. a weapon with Pierce 2 and an attachment which adds Pierce 1)
  */
  constructor(data) {
    super();
    this.data = data;
  }

  /** @override */
  static get defaultOptions() {
    return foundry.utils.mergeObject(
      super.defaultOptions,
      {
        title: game.i18n.localize("SWFFG.UI.Item.EmbeddedEditor"), // should not be seen by anyone, as it is dynamically set on getData()
        //height: 720,
        width: 520,
        template: `${SYSTEM_PATH}/templates/items/dialogs/ffg-embedded-itemattachment.html`,
        closeOnSubmit: false,
        submitOnClose: true,
        submitOnChange: true,
        resizable: true,
        classes: ["starwarsffg", "flat_editor", "sheet", "ffg-embedded-editor"],
        tabs: [{ navSelector: ".tabs", contentSelector: ".content", initial: "tab1"}],
        scrollY: [".modification_container"],
      }
    );
  }

  /** @override */
  get template() {
    const path = `${SYSTEM_PATH}/templates/items/dialogs`;
    return `${path}/ffg-embedded-${this.data.clickedObject.type}.html`;
  }

  /** @override */
  async getData(_options) {
    // update the title since it isn't available when creating the application
    this._dynamicTitle = game.i18n.format("SWFFG.Items.Popout.Title", {currentItem: this.data.clickedObject.name, parentItem: this.data.sourceObject.name});
    const data = await this._enrichData();
    return {
      modifierTypes: CONFIG.FFG.allowableModifierTypes,
      modifierChoices: modifierChoicesForSkills(CONFIG.FFG.allowableModifierChoices, this.data.sourceObject?.actor?.system?.skills),
      data: data,
    };
  }

  /**
   * retrieves data and converts rich text editor fields into the enriched version. this results in things like dice displaying
   * @returns {Promise<*>}
   * @private
   */
  async _enrichData() {
    let enriched = this.data;
    enriched.clickedObject.system.enrichedDescription = await foundry.applications.ux.TextEditor.enrichHTML(kitDescription(this.data.clickedObject));
    for (let modification of enriched.clickedObject.system.itemmodifier) {
      modification.system.enrichedDescription = await foundry.applications.ux.TextEditor.enrichHTML(modification.system.description);
    }
    return enriched;
  }

  /** @override */
  activateListeners(html) {
    super.activateListeners(html);
    const editLabel = game.i18n.localize("SWFFG.Editor.EditDescription");
    html.find(".ffg-description prose-mirror > button.toggle").attr({ title: editLabel, "aria-label": editLabel });
    html.find(".flat_editor.dropdown").on("change", this._updateDropdown.bind(this));
    html.find(".flat_editor.add-mod").on("click", this._modControl.bind(this));
    html.find(".flat_editor.add-modification").on("click", this._modificationControl.bind(this));

    // allow drag-and-dropping mods if this is an attachment
    if (this.data.clickedObject.type === "itemattachment") {
      const dragDrop = new foundry.applications.ux.DragDrop({
        permissions: { drop: () => this.isEditable && this.data.sourceObject.isOwner },
        callbacks: { drop: this.onDropMod.bind(this) },
      });
      dragDrop.bind(this.element);
    }
  }

  async onDropMod(event) {
    
    if (this.data.clickedObject.type !== "itemattachment") {
      ui.notifications.info(game.i18n.localize("SWFFG.UI.Item.ModsOnAttachmentsOnly"));
      return;
    }

    let data;

    try {
      data = JSON.parse(event.dataTransfer.getData("text/plain"));
      if (data.type !== "Item") return;
    } catch {
      return false;
    }

    const modifier = await fromUuid(data.uuid);
    if (modifier?.type !== "itemmodifier") return;
    const source = this.data.sourceObject;
    const attachments = foundry.utils.deepClone(source.system.itemattachment);
    const attachment = attachments.find(item => item._id === this.data.clickedObject._id);
    if (!attachment) return;
    attachment.system.itemmodifier ??= [];
    attachment.system.itemmodifier.push(await ItemHelpers.uniqueAttrs(modifier.toObject()));
    await source.update({"system.itemattachment": attachments});
    this.data.clickedObject = attachment;
    await this.render(true);
  }

  /**
   * Controls creating, deleting, or modifying mods (which contain modifiers)
   * @param event
   */
  async _modControl(event) {
    let action = event.currentTarget.getAttribute('data-action');
    if (action === 'create') {
      const nk = new Date().getTime();
      const modifierTypes = CONFIG.FFG.allowableModifierTypes;
      const modifierChoices = CONFIG.FFG.allowableModifierChoices;
      const modificationId = $(event.currentTarget).data("modification-id");
      let direct = this.data.clickedObject.type !== "itemattachment";
      if (modificationId === undefined) {
        // we aren't adding it to a modification, so this is true
        direct = true;
      }

      
      
      
      
      

      let rendered = await foundry.applications.handlebars.renderTemplate(
        `${SYSTEM_PATH}/templates/items/dialogs/ffg-mod.html`,
        {
          modifierTypes: modifierTypes,
          modifierChoices: modifierChoices,
          direct: direct,
          number: modificationId,
          attachmentType: this.data.clickedObject.system.type,
          id: `attr${nk}`,
          attr: {
            modtype: Object.keys(CONFIG.FFG.allowableModifierTypes)[0],
            mod: Object.keys(CONFIG.FFG.allowableModifierChoices[Object.keys(CONFIG.FFG.allowableModifierTypes)[0]])[0],
            value: 1,
          },
        }
      );

      $(event.currentTarget).parent().parent().children(".attributes-list").append(rendered);
      // update the listeners, so we catch events on these new entries
      this.activateListeners($(event.currentTarget).parent().parent().children(".attributes-list"));
      // submit the changes so it gets saved even if the user reloads without closing the editor
      await this._updateObject(undefined, this._getSubmitData());
    } else if (action === 'delete') {
      const modContainer = $(event.currentTarget).parents(".modification_title").find(".attributes-list");
      for (const mod of modContainer.children()) {
        const modId = $(mod).data("attribute");
        const match = this.data.sourceObject.effects.find(i => i.name === modId);
        if (match) {
          
          await this.data.sourceObject.deleteEmbeddedDocuments("ActiveEffect", [match.id]);
        }
      }
      $(event.currentTarget).parent().remove();
      // submit the changes so it gets saved even if the user reloads without closing the editor
      await this._updateObject(undefined, this._getSubmitData());
    }
  }

  /**
   * Controls creating, deleting, or modifying modifications (which go on attachments)
   * @param event
   */
  async _modificationControl(event) {
    if(this.actor && !this.data.sourceObject.parent?.verifyEditModeIsNotEnabled()) return;

    let action = event.currentTarget.getAttribute('data-action');
    if (action === 'create') {
      const modTypeChoices = CONFIG.FFG.allowableModifierTypes;
      const modChoices = CONFIG.FFG.allowableModifierChoices;
      let rendered = await foundry.applications.handlebars.renderTemplate(
        `${SYSTEM_PATH}/templates/items/dialogs/ffg-modification.html`,
        {
          modTypeChoices: modTypeChoices,
          modChoices: modChoices,
          direct: true,
          mod: {
            name: game.i18n.localize("SWFFG.UI.Item.NewModification"),
            system: {
              description: "Placeholder description",
              active: false,
              rank: 0,
              attribute: {},
            },
          },
        }
      );
      $(event.currentTarget).parent().children('.modification_container').append(rendered);
      // update the listeners, so we catch events on these new entries
      this.activateListeners($(event.currentTarget).parent().children('.modification_container'));
      // submit the changes so it gets saved even if the user reloads without closing the editor
      await this._updateObject(undefined, this._getSubmitData());
    } else if (action === 'delete') {
      const modContainer = $(event.currentTarget).parents(".modification_title").find(".attributes-list");
      for (const mod of modContainer.children()) {
        const modId = $(mod).data("attribute");
        const match = this.data.sourceObject.effects.find(i => i.name === modId);
        if (match) {
          
          await this.data.sourceObject.deleteEmbeddedDocuments("ActiveEffect", [match.id]);
        }
      }
      $(event.currentTarget).parent().parent().remove();
      // submit the changes so it gets saved even if the user reloads without closing the editor
      await this._updateObject(undefined, this._getSubmitData());
    }
  }

  /** Prepare changes on the submitted copy before updating the owned item or its effects. */
  async _confirmTypeChange(system) {
    const categories = {weapon: "Weapon Stat", armour: "Armor Stat", vehicle: "Vehicle Stat"};
    const category = categories[system.type];
    if (!category) return true; // Universal items accept every category.

    const choices = CONFIG.FFG.allowableModifierChoices;
    const available = Object.values(choices[category]);
    const equipmentStats = Object.values(categories);
    const resets = [];
    const groups = [system, ...(system.itemmodifier ?? []).map(mod => mod.system)];
    for (const group of groups) {
      for (const attr of Object.values(group?.attributes ?? {})) {
        if (!equipmentStats.includes(attr.modtype) || attr.modtype === category) continue;
        // A shared stat (e.g. encumbrance) only needs its category changed.
        if (!available.some(choice => choice.value === attr.mod)) {
          const old = Object.values(choices[attr.modtype]).find(choice => choice.value === attr.mod);
          const replacement = available[0];
          resets.push([old ? game.i18n.localize(old.label) : attr.mod, game.i18n.localize(replacement.label)]);
          attr.mod = replacement.value;
        }
        attr.modtype = category;
      }
    }
    if (!resets.length) return true;

    // Keep the original value visible and safe for submitOnClose while the dialog is open.
    const select = this.form.elements.namedItem("system.type");
    select.value = this.data.clickedObject.system.type;
    const message = document.createElement("p");
    message.style.textAlign = "justify";
    message.textContent = game.i18n.localize("SWFFG.Items.Popout.Type.Reset");
    const list = document.createElement("ul");
    for (const [before, after] of resets) {
      const row = document.createElement("li");
      row.textContent = before + " → " + after;
      list.append(row);
    }
    const accepted = await foundry.applications.api.DialogV2.confirm({
      classes: ["starwarsffg", "themed"],
      window: {title: game.i18n.localize("SWFFG.Items.Popout.Type.Title")},
      content: message.outerHTML + list.outerHTML,
      yes: {label: "SWFFG.Items.Popout.Type.Confirm"},
      no: {label: "SWFFG.Cancel", default: true},
      rejectClose: false,
    });
    return accepted === true && select.isConnected;
  }

  /**
   * Updates the modifier 2nd level selector when the 1st level is updated
   * @param event "change" event
   */
  async _updateDropdown(event) {
    let new_value = event.currentTarget.value;
    let dropdown = event.currentTarget.getAttribute('data-type');

    if (dropdown === 'modtype') {
      let new_html = '';
      let chosen_config = CONFIG.FFG.allowableModifierChoices[new_value];
      Object.keys(chosen_config).forEach(function (choice) {
        new_html += `<option value="${chosen_config[choice]['value']}">${game.i18n.localize(chosen_config[choice]['label'])}</option>`
      });
      $(event.currentTarget).parent().find(".flat_editor.dropdown.mod").html(new_html);

      // swap the value input between checkbox and number based on modtype
      const valueName = event.currentTarget.name.replace(/\.modtype$/, '.value');
      const $valueInput = $(event.currentTarget).parent().find(".modvalue");
      if (new_value === "Career Skill") {
        $valueInput.replaceWith(`<input name="${valueName}" type="checkbox" class="modvalue" data-attr-id="${$valueInput.data('attr-id')}">`);
      } else if ($valueInput.attr('type') === 'checkbox') {
        $valueInput.replaceWith(`<input name="${valueName}" type="number" class="modvalue" value="0" data-attr-id="${$valueInput.data('attr-id')}">`);
      }
    }
  }

  /** @override */
  async _updateObject(event, initialFormData) {
    const formData = ItemHelpers.explodeFormData(initialFormData);
    if (event?.target?.name === "system.type" && formData.system.type !== this.data.clickedObject.system.type) {
      if (!await this._confirmTypeChange(formData.system)) return;
    }
    const equipped = this.data.sourceObject.system?.equippable?.equipped;

    // removing all itemmodifiers removes them from the form entirely; add them back in as an empty array
    if (!Object.keys(formData.system).includes("itemmodifier")) {
      formData.system.itemmodifier = [];
    }

    // removing all base mods removes them from the form entirely; add back an empty dic (for our deletion keys)
    if (!Object.keys(formData.system).includes("attributes")) {
      formData.system.attributes = {};
    }

    const existingActiveEffects = this.data.sourceObject.getEmbeddedCollection("ActiveEffect");

    // if it's an attachment, locate the attachment to update
    let updateData;
    if (this.data.clickedObject.type === "itemattachment") {
      
      updateData = this.data.sourceObject.system.itemattachment;
      for (let attachment of updateData) {
        if (attachment._id === this.data.clickedObject._id) {
          
          // iterate over the mods on the existing attachment and remove them if they are not present in the new data
          for (let modKey of Object.keys(attachment.system.attributes)) {
            if (!Object.keys(formData.system.attributes).includes(modKey)) {
              
              formData.system.attributes[modKey] = deleteDataField();
              delete attachment.system.attributes[modKey];
              // delete the active effect
              const match = existingActiveEffects.find(i => i.name === modKey);
              if (match) {
               
                await this.data.sourceObject.deleteEmbeddedDocuments("ActiveEffect", [match.id]);
              }
            }
          }
          
          if (Object.keys(formData.system).includes("attributes")) {
            for (const modKey of Object.keys(formData.system.attributes)) {
              
              if (modKey.startsWith("-=")) {
                
                // skip anything queued for deletion
                continue;
              }
              const match = existingActiveEffects.find(i => i.name === modKey);
              const explodedMods = ModifierHelpers.explodeMod(
                formData.system.attributes[modKey].modtype,
                formData.system.attributes[modKey].mod
              );

              const changes = [];
              for (const curMod of explodedMods) {
                changes.push({
                  key: ModifierHelpers.getModKeyPath(curMod['modType'], curMod['mod']),
                  ...EffectHelpers.changeType(),
                  value: formData.system.attributes[modKey].value,
                });
              }

              if (match) {
                // existing entry
                
                await match.update({
                  changes: changes,
                  disabled: !equipped,
                });
              } else {
                // new entry
                const effect = {
                  name: modKey,
                  changes: changes,
                  disabled: !equipped,
                };
                
                await this.data.sourceObject.createEmbeddedDocuments("ActiveEffect", [effect]);
              }
            }
          }

          // repeat the process, but this time for mods on modifications on the attachment
          
          if (Object.keys(formData.system).includes("itemmodifier")) {
            for (const modifier of Object.values(formData.system.itemmodifier)) {
              if (!Object.keys(modifier.system).includes("attributes")) {
                // skip anything that doesn't have attributes
                
                continue;
              }

              for (const modKey of Object.keys(modifier.system.attributes)) {
                
                if (modKey.startsWith("-=")) {
                  
                  // skip anything queued for deletion
                  continue;
                }


                const match = existingActiveEffects.find(i => i.name === modKey);
                const explodedMods = ModifierHelpers.explodeMod(
                  modifier.system.attributes[modKey].modtype,
                  modifier.system.attributes[modKey].mod
                );

                const changes = [];
                for (const curMod of explodedMods) {
                  changes.push({
                    key: ModifierHelpers.getModKeyPath(curMod['modType'], curMod['mod']),
                    ...EffectHelpers.changeType(),
                    value: modifier.system.attributes[modKey].value,
                  });
                }

                const disabled = !(modifier.system.active && equipped);

                if (match) {
                  // existing entry
                  
                  await match.update({
                    changes: changes,
                    disabled: disabled,
                  });
                } else {
                  // new entry
                  const effect = {
                    name: modKey,
                    disabled: disabled,
                    changes: changes,
                  };
                  
                  await this.data.sourceObject.createEmbeddedDocuments("ActiveEffect", [effect]);
                }
              }
            }
          }

          // Arrays are replaced on save. Keep the identity and non-form fields of existing rows.
          const previous = attachment.system.itemmodifier;
          if (previous?.length && previous.length === formData.system.itemmodifier.length) {
            formData.system.itemmodifier = formData.system.itemmodifier.map((row, i) => ({
              ...previous[i], ...row,
              system: {...previous[i].system, ...row.system, attributes: row.system.attributes ?? {}},
            }));
          }

          // merge the existing data in so we end up with all fields present
          attachment = foundry.utils.mergeObject(
            attachment,
            formData,
          );
          // pull the updated data back into our local record of what it should look like
          this.data.clickedObject = attachment;
        }
      }
      await this.data.sourceObject.update({system: {itemattachment: updateData}});
    }

    // if it's a mod, locate the mod to update
    if (this.data.clickedObject.type === "itemmodifier") {
      updateData = this.data.sourceObject.system.itemmodifier;
      for (let modifier of updateData) {
        // select based on names instead of IDs, as IDs are not present here
        if (modifier.name === this.data.clickedObject.name) {
          // iterate over the mods on the existing item and remove them if they are not present in the new data
          for (let modKey of Object.keys(modifier.system.attributes)) {
            if (!Object.keys(formData.system.attributes).includes(modKey)) {
              formData.system.attributes[modKey] = deleteDataField();
              delete modifier.system.attributes[modKey];
              // delete the active effect
              const match = existingActiveEffects.find(i => i.name === modKey);
              if (match) {
                
                await this.data.sourceObject.deleteEmbeddedDocuments("ActiveEffect", [match.id]);
              }
            }
          }
          // merge the existing data in so we end up with all fields present
          modifier = foundry.utils.mergeObject(
            modifier,
            formData,
          );
          // pull the updated data back into our local record of what it should look like
          this.data.clickedObject = modifier;
        }
      }

      // iterate over the submitted data to find new/updated entries
      for (const modKey of Object.keys(formData.system.attributes)) {
        if (modKey.startsWith("-=")) {
          continue;
        }

        const match = existingActiveEffects.find(i => i.name === modKey);
        const explodedMods = ModifierHelpers.explodeMod(
          formData.system.attributes[modKey].modtype,
          formData.system.attributes[modKey].mod
        );

        const changes = [];
        for (const curMod of explodedMods) {
          changes.push({
            key: ModifierHelpers.getModKeyPath(curMod['modType'], curMod['mod']),
            ...EffectHelpers.changeType(),
            value: formData.system.attributes[modKey].value,
          });
        }

        if (match) {
          // existing entry
          
          await match.update({
            changes: changes,
            disabled: !equipped,
          });
        } else {
          // new entry
          const effect = {
            name: modKey,
            changes: changes,
            disabled: !equipped,
          };
          
          await this.data.sourceObject.createEmbeddedDocuments("ActiveEffect", [effect]);
        }
      }
      await this.data.sourceObject.update({system: {itemmodifier: updateData}});
    }
    // needed to re-render the mod form (as the input can change types based on the selected modType)
    this.render(true)
  }
}

export class forcePowerEditor extends itemEditor {
  /*
    Known issues:
    - The description rich text editor doesn't appear to work
  */
  /** @override */
  static get defaultOptions() {
    return foundry.utils.mergeObject(
      super.defaultOptions,
      {
        title: game.i18n.localize("SWFFG.UI.Item.EmbeddedForceEditor"), // should not be seen by anyone, as it is dynamically set on getData()
        //height: 720,
        width: 520,
        closeOnSubmit: false,
        submitOnClose: true,
        submitOnChange: true,
        resizable: true,
        classes: ["starwarsffg", "flat_editor"],
        tabs: [{ navSelector: ".tabs", contentSelector: ".content", initial: "tab1"}],
        scrollY: [".modification_container"],
      }
    );
  }

  /** @override */
  get template() {
    const path = `${SYSTEM_PATH}/templates/items/dialogs`;
    return `${path}/ffg-embedded-upgrade.html`;
  }

    /** @override */
  async getData(_options) {
    // update the title since it isn't available when creating the application
    this._dynamicTitle = game.i18n.format("SWFFG.Items.Popout.Title", {currentItem: this.data.clickedObject.name, parentItem: this.data.sourceObject.name});

    // build out the mod type and mod choices
    let modTypeChoices = CONFIG.FFG.allowableModifierTypes;
    let modChoices = CONFIG.FFG.allowableModifierChoices;
    let activations = CONFIG.FFG.activations;
    let data = await this._enrichData();

    if (this.data.sourceObject?.actor?.system?.skills) {
      data.modifierChoices = modifierChoicesForSkills(modChoices, this.data.sourceObject.actor.system.skills);
    }

    return {
      modTypeChoices: modTypeChoices,
      modChoices: modChoices,
      activations: activations,
      data: data,
    };
  }

  /**
   * Controls creating, deleting, or modifying mods (which contain modifiers)
   * @param event
   */
  async _modControl(event) {
    let action = event.currentTarget.getAttribute('data-action');
    if (action === 'create') {
      const nk = new Date().getTime();
      const modifierTypes = CONFIG.FFG.allowableModifierTypes;
      const modifierChoices = CONFIG.FFG.allowableModifierChoices;
      const modificationId = $(event.currentTarget).data("modification-id");
      const direct = this.data.clickedObject.type !== "itemattachment";

      
      
      
      
      

      let rendered = await foundry.applications.handlebars.renderTemplate(
        `${SYSTEM_PATH}/templates/items/dialogs/ffg-mod.html`,
        {
          modifierTypes: modifierTypes,
          modifierChoices: modifierChoices,
          direct: direct,
          number: modificationId,
          attachmentType: 'all',
          id: `attr${nk}`,
          attr: {
            modtype: Object.keys(CONFIG.FFG.allowableModifierTypes)[0],
            mod: Object.keys(CONFIG.FFG.allowableModifierChoices[Object.keys(CONFIG.FFG.allowableModifierTypes)[0]])[0],
            value: 1,
          },
        }
      );

      $(event.currentTarget).parent().parent().children(".attributes-list").append(rendered);
      // update the listeners, so we catch events on these new entries
      this.activateListeners($(event.currentTarget).parent().parent().children(".attributes-list"));
      // submit the changes so it gets saved even if the user reloads without closing the editor
      await this._updateObject(undefined, this._getSubmitData());
    } else if (action === 'delete') {
      $(event.currentTarget).parent().remove();
      // submit the changes so it gets saved even if the user reloads without closing the editor
      await this._updateObject(undefined, this._getSubmitData());
    }
  }

  /**
   * retrieves data and converts rich text editor fields into the enriched version. this results in things like dice displaying
   * @returns {Promise<*>}
   * @private
   */
  async _enrichData() {
    let enriched = this.data;
    enriched.clickedObject.enrichedDescription = await foundry.applications.ux.TextEditor.enrichHTML(this.data.clickedObject.description);
    return enriched;
  }

  /** @override */
  async _updateObject(event, initialFormData) {
    let formData = initialFormData;
    
    formData = foundry.utils.expandObject(formData);

    // move attributes out of "system" since they aren't here for upgrades
    formData.attributes = formData.system?.attributes;
    delete formData.system?.attributes;
    // make sure attributes is a dictionary instead of whatever they end up being
    if (!Object.keys(formData).includes("attributes") || formData.attributes === undefined) {
      formData.attributes = {};
    }

    const existingActiveEffects = this.data.sourceObject.getEmbeddedCollection("ActiveEffect");

    // iterate over attributes on the specialization and remove any that aren't present in the form
    if (Object.keys(this.data.sourceObject.system.upgrades[this.data.upgradeId]).includes("attributes") && this.data.sourceObject.system.upgrades[this.data.upgradeId].attributes !== undefined) {
      for (const attrKey of Object.keys(this.data.sourceObject.system.upgrades[this.data.upgradeId].attributes)) {
        if (!Object.keys(formData.attributes).includes(attrKey)) {
          formData.attributes[attrKey] = deleteDataField();
          delete this.data.sourceObject.system.attributes[attrKey];
          // delete the active effect
          const match = existingActiveEffects.find(i => i.name === attrKey);
          if (match) {
            
            await this.data.sourceObject.deleteEmbeddedDocuments("ActiveEffect", [match.id]);
          }
        }
      }
    }

    
    // iterate over newly added or updated attributes and create the active effects
    if (Object.keys(formData).includes("attributes")) {
      for (const modKey of Object.keys(formData.attributes)) {
        
        if (modKey.startsWith("-=")) {
          
          // skip anything queued for deletion
          continue;
        }

        const match = existingActiveEffects.find(i => i.name === modKey);
        const explodedMods = ModifierHelpers.explodeMod(
          formData.attributes[modKey].modtype,
          formData.attributes[modKey].mod
        );

        const changes = [];
        for (const curMod of explodedMods) {
          changes.push({
            key: ModifierHelpers.getModKeyPath(curMod['modType'], curMod['mod']),
            ...EffectHelpers.changeType(),
            value: formData.attributes[modKey].value,
          });
        }

        if (match) {
          // existing entry
          
          await match.update({
            changes: changes,
            disabled: !this.data.clickedObject.islearned,
          });
        } else {
          // new entry
          const effect = {
            name: modKey,
            changes: changes,
            disabled: !this.data.clickedObject.islearned,
          };
          
          await this.data.sourceObject.createEmbeddedDocuments("ActiveEffect", [effect]);
        }
      }
    }


    // merge it into the existing upgrade data
    formData = foundry.utils.mergeObject(
      this.data.sourceObject.system.upgrades[this.data.upgradeId],
      formData,
    );

    

    await this.data.sourceObject.update({
      system: {
        upgrades: {
          [this.data.upgradeId]: formData,
        },
      },
    });
  }
}
