import { SYSTEM_ID, SYSTEM_PATH } from "../system-id.mjs";
import {kitDescription} from '../helpers/equipment-kits.mjs';
import {buySpecializationTalent, setSpecializationTalent, specializationProgress, specializationPurchase, specializationSources} from '../helpers/specialization-purchases.js';
import {applyItemAttachment, transferItemEffects} from '../helpers/item-attachments.js';
import {enrichedSheetText,enrichTreeDescriptions} from '../helpers/sheet-text-cache.mjs';
import {summarizeItemQualities,careerSkillChoices,modifierChoicesForSkills} from '../helpers/item-view-data.mjs';
import {advancementTree, affordable, debitXp, serializeXp, specializationLinkChoices, treeCost} from '../helpers/advancement.js';
import CharacteristicIncrease from "../helpers/characteristic-increase.js";
import { LegacyDialogV2 } from "../applications/legacy-dialog-v2.js";
import { deleteDataField } from "../compatibility/data-operators.js";
import ImportHelpers from "../importer/import-helpers.js";
import PopoutEditor from "../popout-editor.js";
import ModifierHelpers from "../helpers/modifiers.js";
import ItemHelpers from "../helpers/item-helpers.js";
import DiceHelpers from "../helpers/dice-helpers.js";
import EmbeddedItemHelpers from "../helpers/embeddeditem-helpers.js";
import ItemOptions from "./item-ffg-options.js";
import {forcePowerEditor, itemEditor} from "./item-editor.js";

async function prepareUpgradeConnections(item, upgrades, count) {
  const slots = Array.from({length: count}, (_, i) => upgrades['upgrade' + i] ??= {size: 'single', visible: false});
  await enrichTreeDescriptions(item, slots);
  for (const [index, slot] of slots.entries()) {
    const width = slot.sizeInt = ItemSheetFFG.SIZE_TO_INT[slot.size];
    for (let top = 1; top <= width; top++) {
      const field = 'isTop' + top + 'Learned';
      if (index < 4) {
        slot[field] = true;
        continue;
      }
      // A connection can end inside a multi-column upgrade on the row above.
      for (let offset = 0; offset < index % 4 + top; offset++) {
        const above = slots[index - 5 + top - offset];
        if (above.sizeInt > offset) slot[field] = above.islearned ?? false;
      }
    }
    slot.isRightLearned = (index + width) % 4 === 0 ? false : slots[index + width]?.islearned ?? false;
  }
}

function attachmentDescription(attachment) {
  const {system} = attachment;
  const localize = key => game.i18n.localize(key);
  const escape = value => foundry.utils.escapeHTML(String(value ?? ''));
  let html = kitDescription(attachment);
  const price = system.price?.value;
  const rarity = system.rarity?.value;
  if (price && price !== '0') html = `<span class="statt" title="${localize('SWFFG.ItemsPrice')}"><i class="fa-solid fa-dollar-sign"></i>${escape(price)}</span>${html}`;
  if (rarity && rarity !== '0') html = `<span class="stat stat-right" title="${localize('SWFFG.ItemsRarity')}"><i class="fa-solid fa-magnifying-glass"></i>${escape(rarity)}</span>${html}`;
  if (system.itemmodifier?.length) {
    html += `<hr><b>${localize('SWFFG.UI.Equipment.Modifications')}</b>:<br>`;
    for (const mod of system.itemmodifier) {
      if (!mod?.system) continue;
      const active = mod.system.active === true || mod.system.active === 'true';
      const icon = active ? 'fa-solid fa-user-check' : 'fa-duotone fa-solid fa-user-xmark';
      const status = localize(active ? 'SWFFG.UI.Item.Installed' : 'SWFFG.UI.Item.NotInstalled');
      html += `<u><i class="${icon}" title="${status}"></i>&nbsp;${escape(mod.name)}</u>:&nbsp;${mod.system.description ?? ''}<br>`;
    }
  }
  return html;
}

/**
 * Extend the basic ItemSheet with some very simple modifications
 * @extends {ItemSheet}
 */

export class ItemSheetFFG extends foundry.appv1.sheets.ItemSheet {

  /** @override */
  static get defaultOptions() {
    return foundry.utils.mergeObject(super.defaultOptions, {
      classes: ["starwarsffg", "sheet", "item"],
      tabs: [{ navSelector: ".sheet-tabs", contentSelector: ".sheet-body", initial: "description" }],
      scrollY: [".sheet-body", ".tab"],
      action: null,
      data: null,
    });
  }

  /** @override */
  get template() {
    const path = `${SYSTEM_PATH}/templates/items`;
    return `${path}/ffg-${this.item.type}-sheet.html`;
  }

  /* -------------------------------------------- */

  static SIZE_TO_INT = {
    "single": 1,
    "double": 2,
    "triple": 3,
    "full": 4
  }

  /** @override */
  async getData(options) {
    let data = super.getData(options);
    // The v14 base sheet already serialized the prepared document into data.data.
    data.item = data.data;
    data.textVerification = data.item.flags?.['swffg-compendium-bilingual']?.review?.userTextVerification;
    // Legacy worlds and old form submissions may still contain `-=key` markers.
    // Remove those markers while rebuilding the current data so they are never persisted again.

    // Search item data only: the v14 sheet context also contains live Documents
    // whose parent/collection references are circular.
    EmbeddedItemHelpers.removeMatchingKeys(data.item.system, key => key.includes('-=attr'));
    // End legacy data cleanup.

    data.data = data.item.system;


    if (options?.action === "update" && this.object.compendium) {
      delete options.data._id;
      data.item = foundry.utils.mergeObject(data.item, options.data);
    } else if (options?.action === "ffgUpdate") {
      delete options?.data?.system?.description;
      if (options?.data?.data) {
        data.data = foundry.utils.mergeObject(data.data, options.data.data);
        // we are going to merge options.data into data.item and can't set data.item.data this way
        delete options.data.data;
      } else {
        data.data = foundry.utils.mergeObject(data.data, options.data);
      }
      data.item = foundry.utils.mergeObject(data.item, options.data); // some fields are read out of item, some are read out of data
    }

    if (this.item.parent?.pack) {
      const {adversaryEquipmentArt} = await import('../helpers/adversary-equipment-art.mjs');
      const equipmentArt = await adversaryEquipmentArt(this.item.parent, [this.item]);
      data.item.img = equipmentArt.get(this.item.id) ?? data.item.img;
    }
    data.classType = this.constructor.name;
    

    data.dtypes = ["String", "Number", "Boolean"];
    if (data?.data?.attributes) {
      for (let attr of Object.values(data.data.attributes)) {
        if (attr?.dtype) {
          attr.isCheckbox = attr.dtype === "Boolean";
        }
      }
    }

    const {longDesc} = data.data;
    const description = this.item.type === 'itemattachment' ? kitDescription(this.item, data.data.description) : data.data.description;
    data.data.hasLongDesc = longDesc !== undefined;
    if (description || data.data.hasLongDesc) {
      const [shortHtml, longHtml] = await Promise.all([
        description ? enrichedSheetText(this.item, description) : undefined,
        data.data.hasLongDesc ? enrichedSheetText(this.item, longDesc) : undefined,
      ]);
      if (description) data.data.enrichedDescription = shortHtml;
      if (data.data.hasLongDesc) data.data.enrichedLongDesc = longHtml;
    }

    data.isTemp = false;
    if (this.object.flags?.[SYSTEM_ID]?.ffgIsOwned || this.object.flags?.[SYSTEM_ID]?.ffgIsTemp) {
      data.isTemp = true;
    }
    data.isOwned = this.object.flags?.[SYSTEM_ID]?.ffgIsOwned;
    data.modTypeSelected = "all";
    if (['weapon', 'shipweapon', 'armour'].includes(this.item.type)) {
      const equipmentStat = (key, label, current, badge, showBadge, hint) => ({
        name: 'data.' + key + '.value', label, base: data.data[key].value, current, badge, showBadge, hint,
        editable: this.isEditable,
      });
      const hp = data.data.hardpoints;
      data.hardpointStat = equipmentStat('hardpoints', 'SWFFG.ItemWeaponHardPoints',
        hp.current, hp.adjusted, true, game.i18n.format('SWFFG.ItemStat.Hardpoints', {current: hp.current, total: hp.adjusted}));
      if (data.data.damage) {
        const {value, adjusted} = data.data.damage;
        data.damageStat = equipmentStat('damage', 'SWFFG.ItemWeaponDamage',
          adjusted, value, adjusted !== value, game.i18n.format('SWFFG.ItemStat.Damage', {current: adjusted, base: value}));
      }
    }

    switch (this.object.type) {
      case "weapon":
        this.position.width = 550;
        this.position.height = 750;
        data.data.enrichedSpecial = data.data.special?.value
          ? await PopoutEditor.renderDiceImages(data.data.special.value, this.actor ?? {}) : '';
        data.modTypeSelected = "weapon";
        break;
      case "shipweapon":
        this.position.width = 550;
        this.position.height = 750;
        data.modTypeSelected = "vehicle";
        break;
      case "itemattachment":
        this.position.width = 500;
        this.position.height = 550;
        data.modTypeSelected = this.object.system.type;
        break;
      case "itemmodifier":
        this.position.width = 450;
        this.position.height = 470;
        data.modTypeSelected = this.object.system.type;
        break;
      case "armour":
        this.position.width = 500;
        this.position.height = 750;
        data.modTypeSelected = "armor";
        break;
      case "gear":
        this.position.width = 385;
        this.position.height = 750;
        break;
      case "shipattachment":
        this.position.width = 385;
        this.position.height = 720;
        data.modTypeSelected = "vehicle";
        break;
      case "ability":
      case "homesteadupgrade":
        this.position.width = 385;
        this.position.height = 615;
        break;
      case "talent":
        this.position.width = 405;
        this.position.height = 535;
        break;
      case "criticalinjury":
      case "criticaldamage":
        this.position.width = 320;
        this.position.height = 500;
        break;
      case "forcepower":
        data.canBuyForcePowerUpgrades = Boolean(this.isEditable && this.item.actor?.isOwner
          && this.item.actor.system.experience && this.item.actor.verifyEditModeIsNotEnabled(false));
        this.position.width = 720;
        this.position.height = 840;
        data.isReadOnly = false;
        if (!this.isEditable) {
          data.isEditing = false;
          data.data.isEditing = false;
          data.isReadOnly = true;
        }
        data.renderedDesc = data.data.renderedDesc = await PopoutEditor.renderDiceImages(data.item.system.description, this.actor ?? {});
        await prepareUpgradeConnections(this.item, data.data.upgrades, 16);
        break;
      case "specialization": {
        const treePresentation = await import('../helpers/talent-tree-presentation.js');
        const bookPresentation = await import('../helpers/book-tree-presentation.js');
        data.bookTree = bookPresentation.bookTreeContext(data.item, await bookPresentation.loadBookTreeRegistry(), {lang:game.i18n.lang,skills:CONFIG.FFG.skills,localize:key=>game.i18n.localize(key)});
        const owner = this.item.actor;
        data.ownedTalentTree = Boolean(owner);
        data.manualTalentEdit = Boolean(owner?.isOwner && this.isEditable && owner.sheet._manualEditMode);
        const sources = owner ? specializationSources(owner) : null;
        const progress = sources && this._specializationProgress(owner, sources);
        const canLinkExisting = game.user.isGM && data.manualTalentEdit;
        const linkedSlots = this.item.flags?.[SYSTEM_ID]?.existingTalentSlots ?? {};
        const linkChoices = canLinkExisting ? this._specializationLinkChoices(owner, sources) : null;
        data.data.enrichedDescription = treePresentation.treeHeaderDescription(data.data.enrichedDescription, data.item.name);
        this.position.width = 850;
        this.position.height = 1005;
        data.isReadOnly = !this.isEditable;
        const slots = Array.from({length: 20}, (_, index) => data.data.talents['talent' + index] ??= {name: ''});
        await treePresentation.prepareBookTalents(this.item, slots, data.data.talents);
        for (let x = 0; x < 20; x++) {
          const treeTalent = data.data.talents[`talent${x}`];
          const key = `talent${x}`;
          treeTalent.automatic = progress?.automatic.has(key);
          treeTalent.canLinkExisting = canLinkExisting && (Boolean(linkedSlots[key]) || linkChoices(key).length > 0);
          treeTalent.canBuy = Boolean(progress && this.isEditable && owner.isOwner && !data.manualTalentEdit && treeTalent.name && !progress.learned.has(key));
          treeTalent.purchaseBlocked = treeTalent.canBuy && !progress.open.has(key);
          if (x - 4 < 0) {
            data.data.talents[`talent${x}`].isTopLearned = false;
          } else {
            data.data.talents[`talent${x}`].isTopLearned = data.data.talents[`talent${x-4}`]?.islearned ?? false;
          }

          if ((x + 1) % 4 == 0) {
            data.data.talents[`talent${x}`].isRightLearned = false;
          } else {
            data.data.talents[`talent${x}`].isRightLearned = data.data.talents[`talent${x+1}`]?.islearned ?? false;
          }
        }
        break;
      }
      case "species": {
        this.position.width = 550;
        this.position.height = 650;

        const attributesForCharacteristics = Object.keys(data.data.attributes).filter((key) => {
          return Object.keys(CONFIG.FFG.characteristics).includes(key);
        });

        const speciesCharacteristics = attributesForCharacteristics.map((key) => Object.assign(data.data.attributes[key], { key }));
        data.characteristics = Object.keys(CONFIG.FFG.characteristics).map((key) => {
          let attr = speciesCharacteristics.find((item) => item.mod === key);

          if (!attr) {
            data.data.attributes[`${key}`] = {
              modtype: "Characteristic",
              mod: key,
              value: 0,
              exclude: true,
            };
            attr = {
              key: `${key}`,
              value: 0,
            };
          } else {
            data.data.attributes[`${key}`].exclude = true;
          }

          return {
            id: attr.key,
            key,
            value: attr?.value ? parseInt(attr.value, 10) : 0,
            modtype: "Characteristic",
            mod: key,
            label: game.i18n.localize(CONFIG.FFG.characteristics[key].label),
          };
        });

        if (!data.data.attributes?.Wounds) {
          data.data.attributes.Wounds = {
            modtype: "Stat",
            mod: "Wounds",
            value: 0,
            exclude: true,
          };
        } else {
          data.data.attributes.Wounds.exclude = true;
        }
        if (!data.data.attributes?.Strain) {
          data.data.attributes.Strain = {
            modtype: "Stat",
            mod: "Strain",
            value: 0,
            exclude: true,
          };
        } else {
          data.data.attributes.Strain.exclude = true;
        }

        break;
      }
      case "career":
        this.position.width = 500;
        this.position.height = 600;
        if (Object.keys(this.object.system.specializations).length === 0) {
          // handlebars sucks
          data.data.specializations = false;
        } else {
          for (const specializationId of Object.keys(data.data.specializations)) {
            if (!fromUuidSync(data.data.specializations[specializationId].source)) {
              // this item no longer exists, tag it as broken
              data.data.specializations[specializationId].broken = true;
            }
          }
        }
        if (Object.keys(this.object.system.signatureabilities).length === 0) {
          // handlebars sucks
          data.data.signatureabilities = false;
        } else {
          for (const signatureAbilityId of Object.keys(data.data.signatureabilities)) {
            if (!fromUuidSync(data.data.signatureabilities[signatureAbilityId].source)) {
              // this item no longer exists, tag it as broken
              data.data.signatureabilities[signatureAbilityId].broken = true;
            }
          }
        }
        break;
      case "signatureability": {
        const {open, local} = advancementTree(this.item, [], {strict: true});
        const owner = this.item.actor;
        this.position.width = 720;
        this.position.height = 545;
        data.data.isReadOnly = false;
        if (!this.isEditable) {
          data.data.isEditing = false;
          data.data.isReadOnly = true;
        }
        await prepareUpgradeConnections(this.item, data.data.upgrades, 8);
        for (let x = 0; x < 8; x++) {
          const key = `upgrade${x}`;
          data.data.upgrades[key].purchaseCost = treeCost(this.item, key);
          data.data.upgrades[key].canPurchase = owner?.type === 'character' && owner.isOwner && open.has(key) && !local.has(key);
        }
        break;
      }
      case "background": {
        this.position.height = 545;
        data.data.backgroundTypes = CONFIG.FFG.characterCreator.backgroundTypes;
        break;
      }
      case "obligation": {
        this.position.height = 545;
        data.data.obligationTypes = CONFIG.FFG.characterCreator.obligationTypes;
        data.data.subtypes = CONFIG.FFG.characterCreator.obligationSubTypes;
        break;
      }
      case "motivation": {
        this.position.height = 545;
        const choices = Object.values(CONFIG.FFG.characterCreator.motivationTypes);
        const current = data.item.system.type;
        if (!choices.some(choice => choice.value === current)) choices.push({value: current ?? '', label: current || 'SWFFG.CareerSkills.None'});
        data.data.motivationTypes = choices;
        break;
      }
      default:
    }

    data.FFG = CONFIG.FFG;

    if (this.item.type === 'career' || this.item.type === 'specialization') {
      data.careerSkills = careerSkillChoices(this.actor?.system?.skills ?? CONFIG.FFG.skills);
    }

    // get summarized data for qualities (e.g. weapons)
    data = this._getSummarizedQualities(data);

    data.modifierTypes = CONFIG.FFG.allowableModifierTypes;
    data.modifierChoices = modifierChoicesForSkills(CONFIG.FFG.allowableModifierChoices, this.actor?.system?.skills);

    return data;
  }

  /**
   * Summarizes the qualities of an item (drawing from both the direct qualities and those added by attachments)
   * The goal is to provide a unified view (e.g. "Accurate 3" instead of "Accurate 1" and "Accurate 2 - from attachment")
   * This data is intended for user viewing only; it should not be submitted back or otherwise used to update anything
   * @param data (from getData)
   * @returns {*}
   * @private
   */
  _getSummarizedQualities(data) {
    data.data.doNotSubmit = {qualities:summarizeItemQualities(data.data)};
    return data;
  }

  /* -------------------------------------------- */

  /** Bind drops to this sheet, including when another sheet has the same type. */
  _bindItemDropTarget(html,dropSelector,drop){
    const root=html[0];if(!root)return;
    new foundry.applications.ux.DragDrop({dragSelector:'.item',dropSelector,
      permissions:{dragstart:this._canDragStart.bind(this),drop:this._canDragDrop.bind(this)},callbacks:{drop:drop.bind(this)}}).bind(root);
  }

  /** @override */
  activateListeners(html) {
    super.activateListeners(html);
    return this._activateFFGListeners(html);
  }

  /** Bind Star Wars FFG listeners independently from the V1 sheet lifecycle. */
  _activateFFGListeners(html) {
    void this._promptForUnconfiguredCharacteristicTalents();
    const editDescription = html.find(".ffg-description prose-mirror > button.toggle");
    if (editDescription.length) {
      const label = game.i18n.localize("SWFFG.Editor.EditDescription");
      editDescription.attr({ title: label, "aria-label": label });
    }
    html.find('.specialization-talent input[data-manual-talent]').on('change', async event => {
      event.stopPropagation();
      const input = event.currentTarget;
      const owner = this.item.actor;
      const talentKey = input.closest('.specialization-talent')?.id;
      if (!owner?.isOwner || !this.isEditable || !owner.sheet._manualEditMode || !this.item.system.talents[talentKey]?.name) return;
      if (this._specializationProgress(owner).automatic.has(talentKey)) return;
      await this._setSpecializationTalent(owner, talentKey, input.checked);
    });
    html.find('[data-link-existing-talent]').on('click', event => {
      event.preventDefault();
      event.stopPropagation();
      const key = event.currentTarget.closest('.specialization-talent')?.id;
      return this._linkExistingSpecializationTalent(key).catch(error => ui.notifications.error(error.message));
    });
    html.find('[data-buy-talent]').on('click', event => {
      event.preventDefault();
      event.stopPropagation();
      return this._buySpecializationTalent(event.currentTarget.closest('.specialization-talent')?.id);
    });
    html.find(".ffg-purchase").click(async (ev) => {
      if(this.actor && !this.actor?.verifyEditModeIsNotEnabled()) return;
      await this._handleItemBuy(ev)
    });

    // register sheet options
    if (["gear", "weapon", "armour"].includes(this.object.type)) {
      this.sheetoptions = new ItemOptions(this, html);
      this.sheetoptions.register("enablePrice", {
        name: game.i18n.localize("SWFFG.SheetOptions2.EnablePrice.Name"),
        hint: game.i18n.localize("SWFFG.SheetOptions2.EnablePrice.Hint"),
        type: "Boolean",
        default: true,
      });
      this.sheetoptions.register("enableRarity", {
        name: game.i18n.localize("SWFFG.SheetOptions2.enableRarity.Name"),
        hint: game.i18n.localize("SWFFG.SheetOptions2.enableRarity.Hint"),
        type: "Boolean",
        default: true,
      });

      if (this.object.type === "gear") {
        this.sheetoptions.register("medicalType", {
          name: game.i18n.localize("SWFFG.SheetOptions2.isMedical.Name"),
          hint: game.i18n.localize("SWFFG.SheetOptions2.isMedical.Hint"),
          type: "Array",
          default: 0,
          options: {
            0: game.i18n.localize("SWFFG.MedicalItemType.No"),
            1: game.i18n.localize("SWFFG.MedicalItemType.Stimpack"),
            2: game.i18n.localize("SWFFG.MedicalItemType.EmergencyRepairPatch"),
          },
        });
      }
      if (this.object.type === "weapon") {
        this.sheetoptions.register("enableAmmo", {
          name: game.i18n.localize("SWFFG.SheetOptions2.enableAmmo.Name"),
          hint: game.i18n.localize("SWFFG.SheetOptions2.enableAmmo.Hint"),
          type: "Boolean",
          default: false,
        });
      }
    }

    // Bind the legacy tab layout inside the current sheet.
    const htmlElement = html.get(0);
    const sheetTabs = new foundry.applications.ux.Tabs({
      navSelector: ".sheet-tabs",
      contentSelector: ".sheet-body",
      initial: this._sheetTab ?? htmlElement.querySelector(".sheet-tabs [data-tab]")?.dataset.tab,
      callback: (_event, _tabs, tabName) => { this._sheetTab = tabName; },
    });
    sheetTabs.bind(htmlElement);
    this._tabs = [sheetTabs];

    html.find(".items .item, .header-description-block .item, .injuries .item").click(async (ev) => {
      const li = $(ev.currentTarget);
      let itemId = li.data("itemId");
      const itemType = li.data("itemType");
      let item;
      let itemDetails;
      if (itemType === "ability") {
        item = this.item.system.abilities[itemId];
        itemDetails = {
          name: item.name,
          description: item.system.description,
        };
      } else if (itemType === "talent") {
        item = await fromUuid(this.item.system.talents[itemId].source);
        if (item) {
          itemDetails = {
            name: item.name,
            description: item.system.description,
          };
        }
      }
      if (item) {
        await this._itemDisplayDetails(item, ev, itemDetails);
      }
    });

    // Toggle attachment and mod details (not actually force powers, but we are reusing it!)
      html.find(".expand-desc").click(async (ev) => {
        ev.stopPropagation();
        if (!$(ev.target).hasClass("fa-trash") && !$(ev.target).hasClass("fas") && !$(ev.target).hasClass("rollable")) {
          
          await this._itemDisplayDesc($(ev.currentTarget).data("desc"), ev);
        } else {
          if (!$(ev.target).hasClass("fa-trash")) {
            // edit the item
            
            // pull the item which the edit is on
            const li = $(ev.currentTarget);
            const clickedId = li.data('item-id');
            const clickedType = li.data('item-type');
            const parentObject = await fromUuid(this.object.uuid);
            // locate the clicked object on the parent
            let clickedObject = parentObject.system[clickedType].find(i => i._id === clickedId);
            if (!clickedObject) {
              // this is most likely a unique mod - we have to look it up by name :|
              clickedObject = parentObject.system[clickedType].find(i => i.name === li.data('upgrade-name'));
            }
            
            const typeChoices = {};
            for (const key of Object.keys(CONFIG.FFG.itemmodifier_types)) {
              const entry = CONFIG.FFG.itemmodifier_types[key];
              typeChoices[entry.value] = game.i18n.localize(entry.label);
            }
            const data = {
              sourceObject: this.object,
              clickedObject: clickedObject,
              typeChoices: typeChoices,
            }
            new itemEditor(data).render(true);
          }
        }
      });

    html.find(".item-delete").click(async (ev) => {
      const li = $(ev.currentTarget);
      let itemId = li.data("itemId");
      const itemType = li.data("itemType");
      if (itemType === "ability") {
        const item = this.item.system.abilities[itemId];
        await this._deleteAbility(item, event);
      } else if (itemType === "talent") {
        const item = this.item.system.talents[itemId];
        await this._deleteTalent(item, event);
      }
    });

    if (this.object.type === "talent") {
      if (!Hooks?.events[`closeAssociatedTalent_${this.object._id}`]?.length && (typeof this._submitting === "undefined" || this._priorState <= 0)) {
        Hooks.once(`closeAssociatedTalent_${this.object._id}`, (item) => {
          item.object.flags.clickfromparent = [];
          Hooks.off(`closeAssociatedTalent_${item.object._id}`);
        });
      }
    }

    // Everything below here is only needed if the sheet is editable
    if (!this.isEditable) return;

    // Add or Remove Attribute
    html.find(".attributes").on("click", ".attribute-control", ModifierHelpers.onClickAttributeControl.bind(this));

    // Swap value input between checkbox and number when modtype changes
    html.find(".attributes").on("change", ".flat_editor.dropdown.modtype", (event) => {
      const new_value = event.currentTarget.value;
      const valueName = event.currentTarget.name.replace(/\.modtype$/, '.value');
      const $valueInput = $(event.currentTarget).parent().find(".modvalue");
      if (new_value === "Career Skill") {
        $valueInput.replaceWith(`<input name="${valueName}" type="checkbox" class="modvalue" data-attr-key="${$valueInput.data('attr-key')}">`);
      } else if ($valueInput.attr('type') === 'checkbox') {
        $valueInput.replaceWith(`<input name="${valueName}" type="number" class="modvalue" value="0" data-attr-key="${$valueInput.data('attr-key')}">`);
      }
    });

    if (["signatureability"].includes(this.object.type)) {
      html.find(".talent-action").on("click", this._onClickTalentControl.bind(this));
      html.find(".talent-actions .fa-cog").on("click", ModifierHelpers.popoutModiferWindow.bind(this));
      html.find(".talent-modifiers .fa-cog").on("click", this._onClickUpgradeEdit.bind(this));
    }

    if (["forcepower"].includes(this.object.type)) {
      html.find(".talent-action").on("click", this._onClickTalentControl.bind(this));
      html.find(".talent-actions .fa-cog").on("click", ModifierHelpers.popoutModiferWindow.bind(this));
      html.find(".talent-modifiers .fa-cog").on("click", this._onClickUpgradeEdit.bind(this));
    }

    if (this.object.type === "specialization") {
      html.find(".talent-action").on("click", this._onClickTalentControl.bind(this));
      html.find(".talent-actions .fa-cog").on("click", ModifierHelpers.popoutModiferWindow.bind(this));
      this._bindItemDropTarget(html,'.specialization-talent',this._onDropTalentToSpecialization);
    } else if (this.object.type === "career") {
      this._bindItemDropTarget(html,'.tab.career',this._onDragItemCareer);
      // handle click events for specialization and signature ability on careers
      html.find(".item-delete").on("click", async (event) => {
        event.stopPropagation();
        const itemId = $(event.target).data("specialization-id");
        const itemType = $(event.target).data("item-type");
        if (itemType === "specialization") {
          const updateData = this.object.system.specializations;
          delete updateData[itemId];
          updateData[itemId] = deleteDataField();
          this.object.update({system: {specializations: updateData}})
        } else if (itemType === "signatureability") {
          const updateData = this.object.system.signatureabilities;
          delete updateData[itemId];
          updateData[itemId] = deleteDataField();
          this.object.update({system: {signatureabilities: updateData}})
        }
      });
      // handle click events for specialization and signature ability on careers
      html.find(".item-pill2").on("click", async (event) => {
        event.stopPropagation();
        const itemId = $(event.target).data("specialization-id");
        const itemType = $(event.target).data("item-type");
        let item = game.items.get(itemId);
        if (!item) {
          // it was removed or came from a compendium, try that instead
          if (itemType === "specialization") {
            item = await fromUuid(this.object.system.specializations[itemId].source);
          } else if (itemType === "signatureability") {
            item = await fromUuid(this.object.system.signatureabilities[itemId].source);
          }
        }
        new Item(item).sheet.render(true);
      });
    } else if (this.object.type === "species") {
      this._bindItemDropTarget(html,'.tab.talents',this.onDropItemToSpecies);

      // handle click events for talents on species
      html.find(".item-delete").on("click", async (event) => {
        event.stopPropagation();
        const itemId = $(event.target).data("talent-id");
        const itemType = $(event.target).data("item-type");
        if (itemType === "talent") {
          const updateData = this.object.system.talents;
          delete updateData[itemId];
          updateData[itemId] = deleteDataField();
          await this.object.update({system: {talents: updateData}})
        }
      });
       // handle click events for specialization and signature ability on careers
      html.find(".item-pill2").on("click", async (event) => {
        event.stopPropagation();
        const itemId = $(event.target).data("talent-id");
        let item = await fromUuid(this.object.system.talents[itemId].source);
        new Item(item).sheet.render(true);
      });
    }

    // hidden here instead of css to prevent non-editable display of edit button
    html.find(".popout-editor").on("mouseover", (event) => {
      $(event.currentTarget).find(".popout-editor-button").show();
    });
    html.find(".popout-editor").on("mouseout", (event) => {
      $(event.currentTarget).find(".popout-editor-button").hide();
    });
    html.find(".popout-editor .popout-editor-button").on("click", this._onPopoutEditor.bind(this));

    // Roll from [ROLL][/ROLL] tag.
    html.find(".rollSkillDirect").on("click", async (event) => {
      event.preventDefault();
      event.stopPropagation();

      let data = event.currentTarget.dataset;
      if (data) {
        let sheet = this.actor.data;
        let skill = sheet.data.skills[data["skill"]];
        let characteristic = sheet.data.characteristics[skill.characteristic];
        let difficulty = data["difficulty"];
        await DiceHelpers.rollSkillDirect(skill, characteristic, difficulty, sheet);
      }
    });

    if (["weapon", "armour", "itemattachment", "shipweapon"].includes(this.object.type)) {
      const itemToItemAssociation = new foundry.applications.ux.DragDrop({
        dragSelector: ".item",
        dropSelector: null,
        permissions: { dragstart: true, drop: true },
        callbacks: { drop: this._onDropItem.bind(this) },
      });
      itemToItemAssociation.bind(html[0]);

      //commented out the ability to add on-the-fly qualities/attachments
      //html.find(".resource.pills.itemmodifier .block-title, .resource.pills.itemattachment .block-title").append("<i class='far fa-plus-square add-new-item'></i>");

      // html.find(".resource.pills.itemmodifier").on("click", async (event) => {

      //   const tempItem = await EmbeddedItemHelpers.createNewEmbeddedItem("itemmodifier", {attributes: {}, description: "", rank: 1}, {ffgTempId: this.object.id, ffgParentApp: this.appId} );

      //   let data = {};
      //   this.object.data.data[tempItem.type].push(tempItem);
      //   setProperty(data, `data.${tempItem.type}`, this.object.data.data[tempItem.type]);
      //   await this.object.update(data);
      //   tempItem.data.flags.ffgTempItemIndex = this.object.data.data[tempItem.type].findIndex((i) => i._id === tempItem.data._id);
      //   tempItem.sheet.render(true);
      // });

      // html.find(".resource.pills.itemattachment").on("click", async (event) => {
      //   const tempItem = await EmbeddedItemHelpers.createNewEmbeddedItem("itemattachment", {attributes: {}, description: "", itemmodifier: []}, {ffgTempId: this.object.id, ffgUuid: this.item.uuid, ffgParentApp: this.appId,});

      //   let data = {};
      //   this.object.data.data[tempItem.type].push(tempItem);
      //   setProperty(data, `data.${tempItem.type}`, this.object.data.data[tempItem.type]);
      //   await this.object.update(data);

      //   tempItem.data.flags.ffgTempItemIndex = this.object.data.data[tempItem.type].findIndex((i) => i._id === tempItem.data._id);

      //   tempItem.sheet.render(true);
      // });
    }

    html.find(".item-pill .item-delete, .additional .add-modifier .item-delete").on("click", (event) => {
      event.preventDefault();
      event.stopPropagation();

      const li = event.currentTarget;
      const parent = $(li).parent()[0];
      const itemType = parent.dataset.itemName;
      const itemIndex = parent.dataset.itemIndex;

      const items = this.object.system[itemType];
      items.splice(itemIndex, 1);

      let formData = {};
      foundry.utils.setProperty(formData, `data.${itemType}`, items);

      this.object.update(formData);
    });

    html.find(".item-delete").on("click", async (event) => {
      
      event.preventDefault();
      event.stopPropagation();

      const li = event.currentTarget;
      const parent = $(li).parent().parent()[0];
      const itemType = parent.dataset.itemType;
      const itemIndex = parent.dataset.itemIndex;

      // locate all effects from this item
      const existingEffects = this.object.getEmbeddedCollection("ActiveEffect");

      const toDeleteEffects = [];
      const removedItem = this.object.system[itemType][itemIndex];
      
      
      
      // check for attachment
      if (itemType === "itemattachment") {
        // iterate over embedded modifiers
        
        if (Object.keys(removedItem.system).includes("itemmodifier")) {
          for (const modifier of removedItem.system.itemmodifier) {
            
            if (Object.keys(modifier.system).includes("attributes")) {
              for (const modAttrName of Object.keys(modifier.system.attributes)) {
                
                const match = existingEffects.find(i => i.name === modAttrName);
                if (match) {
                  
                  toDeleteEffects.push(match.id);
                }
              }
            }
          }
        }
      }

      // iterate over direct modifiers
      if (Object.keys(removedItem.system).includes("attributes")) {
        for (const modAttrName of Object.keys(removedItem.system.attributes)) {
          
          const match = existingEffects.find(i => i.name === modAttrName);
          if (match) {
            
            toDeleteEffects.push(match.id);
          }
        }
      }

      
      
      await this.object.deleteEmbeddedDocuments("ActiveEffect", toDeleteEffects);

      const items = this.object.system[itemType];
      items.splice(itemIndex, 1);

      let formData = {};
      foundry.utils.setProperty(formData, `data.${itemType}`, items);

      this.object.update(formData);
    });

    html.find(".item-pill .rank").on("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      const li = $(event.currentTarget).parent()[0];
      const itemType = li.dataset.itemName;
      const itemIndex = li.dataset.itemIndex;

      const item = this.object.system[itemType][parseInt(itemIndex, 10)];
      if (item) {
        const title = `${this.object.name} ${item.name}`;

        new LegacyDialogV2(
          {
            title,
            content: {
              item,
              type: itemType,
              parenttype: this.object.type,
            },
            buttons: {
              done: {
                icon: '<i class="fas fa-check"></i>',
                label: game.i18n.localize("SWFFG.ButtonAccept"),
                callback: (html) => {
                  switch (itemType) {
                    case "itemmodifier": {
                      const formData = {};
                      const items = $(html).find("input");

                      items.each((index) => {
                        const input = $(items[index]);
                        const name = input.attr("name");
                        const id = input[0].dataset.itemId;

                        let arrayItem = this.object.system[itemType].findIndex((i) => i._id === id);

                        if (arrayItem > -1) {
                          foundry.utils.setProperty(this.object.system[itemType][arrayItem], name, parseInt(input.val(), 10));
                        }
                      });

                      foundry.utils.setProperty(formData, `data.${itemType}`, this.object.system[itemType]);
                      this.object.update(formData);

                      break;
                    }
                    case "itemattachment": {
                      break;
                    }
                  }
                },
              },
              cancel: {
                icon: '<i class="fas fa-times"></i>',
                label: game.i18n.localize("SWFFG.Cancel"),
              },
            },
          },
          {
            classes: ["dialog", "starwarsffg"],
            template: `${SYSTEM_PATH}/templates/items/dialogs/ffg-edit-${itemType}.html`,
          }
        ).render(true);
      }
    });

    html.find(".item-pill, .additional .add-modifier .fa-edit").on("click", async (event) => {
      event.preventDefault();
      event.stopPropagation();
      const li = event.currentTarget;
      let itemType = li.dataset.itemName;
      let itemIndex = li.dataset.itemIndex;

      if ($(li).hasClass("adjusted")) {
        // loads modifiers added by other things, e.g. attachments
        return await EmbeddedItemHelpers.loadItemModifierSheet(this.object.id, itemType, itemIndex, this.object?.actor?.id);
      }

      if ($(li).hasClass("fa-edit")) {
        const parent = $(li).parent()[0];
        itemType = parent.dataset.itemName;
        itemIndex = parent.dataset.itemIndex;
      }

      const item = this.object.system[itemType][itemIndex];

      let temp = {
        ...item,
        flags: {
          [SYSTEM_ID]: {
            ffgTempId: this.object.id,
            ffgTempItemType: itemType,
            ffgTempItemIndex: itemIndex,
            ffgIsTemp: true,
            ffgParent: this.object.flags,
          }
        },
        ownership: {
          default: CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER
        },
      };
      if (this.object.isEmbedded) {

        temp = {
          ...item,
          flags: {
            [SYSTEM_ID]: {
              ffgTempId: this.object.id,
              ffgTempItemType: itemType,
              ffgTempItemIndex: itemIndex,
              ffgIsTemp: true,
              ffgUuid: this.object.uuid,
              ffgIsOwned: this.object.isEmbedded,
            }
          },
          ownership: {
            default: CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER,
          }
        };
      }

      delete temp.id;
      delete temp._id;
      temp.ownership = {
        default: CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER,
      }
      let tempItem = await new Item(temp, { temporary: true });

      tempItem.sheet.render(true);
    });

    html.find(".additional .modifier-active").on("click", async (event) => {
      event.preventDefault();
      event.stopPropagation();
      const li = event.currentTarget;
      const parent = $(li).parent()[0];
      let itemType = parent.dataset.itemName;
      let itemIndex = parent.dataset.itemIndex;

      // "item" here is the item which the user toggled the modifier for
      const item = this.object.system[itemType][itemIndex];
      item.system.active = !item.system.active;

      if (this.object.flags[SYSTEM_ID].ffgTempId && this.object.flags[SYSTEM_ID].ffgTempId !== this.object._id) {
        // this is a temporary sheet for an embedded item

        item.flags = {
          [SYSTEM_ID]: {
            ffgTempId: this.object.id,                // here, this represents the ID of the item this is on
            ffgTempItemType: itemType,                // modified item type
            ffgTempItemIndex: itemIndex,              // modified item index
            ffgParent: this.object.flags,             // flags from the parent
            ffgIsTemp: true,                          // this is a temporary item
          }
        };

        await EmbeddedItemHelpers.updateRealObject(item, {system: { active: item.system.active}});

      } else {
        let formData = {};
        foundry.utils.setProperty(formData, `data.${itemType}`, this.object.system[itemType]);
        this.object.update(formData);
      }

      this.object.sheet.render(true);
    });

    html.find(".additional .add-new-item").on("click", async (event) => {
      event.preventDefault();
      event.stopPropagation();
      const li = event.currentTarget;
      let itemType = li.dataset.acceptableType;
      let parentModType = (["weapon", "armour", "vehicle", "all"]).includes(this.object?.system?.type) ? this.object.system?.type : "all"

      let temp = {
        img: "icons/svg/mystery-man.svg",
        name: "Item Mod",
        type: itemType,
        flags: {
          [SYSTEM_ID]: {
            ffgTempId: this.object.id,                  // here, this represents the ID of the item this was added to
            ffgTempItemType: itemType,                  // added item type
            ffgTempItemIndex: -1,                       // index of the added item within the parent
            ffgParent: this.object.flags[SYSTEM_ID],   // flags from the parent
            ffgIsTemp: true,                            // this is a temporary item
            ffgUuid: this.object.uuid,                  // resolves the parent item, including embedded items
            ffgIsOwned: this.object.isEmbedded,         // selects the controls for actor-owned items
          }
        },
        system: {
          attributes: {},
          description: "",
          type: parentModType
        },
      };

      let tempItem = await new Item(temp, { temporary: true });
      

      this.object.system[itemType].push(tempItem.toJSON());
      await this.object.update(
        {
          system: {
            [itemType]: this.object.system[itemType],
          }
        }
      );
      this.object.sheet.render(true);
    });
  }

  async _findTalentDocument(itemId, name) {
    return game.items.get(itemId)
      ?? await ImportHelpers.findCompendiumEntityById("Item", itemId)
      ?? await ImportHelpers.findCompendiumEntityByName("Item", name);
  }

  async _configureCharacteristicTalent(owner, itemId, name, talentKey) {
    if (!CharacteristicIncrease.matches({type: "talent", name})) return null;
    const talent = await this._findTalentDocument(itemId, name);
    if (!talent || !CharacteristicIncrease.matches(talent)) {
      ui.notifications.warn(game.i18n.format("SWFFG.UI.Item.TalentNotFound", {name}));
      return false;
    }
    const configured = await CharacteristicIncrease.choose(talent.toObject(), owner);
    if (!configured) return false;
    const choice = configured.flags[SYSTEM_ID].characteristicIncrease;
    choice.sourceSpecializationId = this.object.id;
    choice.sourceTalentKey = talentKey;
    return configured;
  }

  async _promptForUnconfiguredCharacteristicTalents() {
    if (this.object.type !== "specialization") return;
    const ownerId = this.object.flags?.[SYSTEM_ID]?.ffgUuid?.split(".")[1];
    const owner = this.object.parent?.documentName === "Actor" ? this.object.parent : game.actors.get(ownerId);
    if (!owner || owner.isOwner === false) return;
    this._characteristicChoicePrompts ??= new Set();
    for (const [talentKey, talent] of Object.entries(this.object.system.talents ?? {})) {
      if (!talent.islearned || !CharacteristicIncrease.matches({type: "talent", name: talent.name})) continue;
      const exists = owner.items.some(item => {
        const source = item.flags?.[SYSTEM_ID]?.characteristicIncrease;
        return source?.sourceSpecializationId === this.object.id && source?.sourceTalentKey === talentKey;
      });
      const promptKey = `${this.object.id}.${talentKey}`;
      if (exists || this._characteristicChoicePrompts.has(promptKey)) continue;
      this._characteristicChoicePrompts.add(promptKey);
      const configured = await this._configureCharacteristicTalent(owner, talent.itemId, talent.name, talentKey);
      if (configured) await owner.createEmbeddedDocuments("Item", [configured]);
    }
  }

  _specializationProgress(owner, sources = specializationSources(owner)) {
    return specializationProgress(this.item, sources);
  }

  _specializationLinkChoices(owner, sources = specializationSources(owner)) {
    return specializationLinkChoices(this.item, sources.specializations, sources.standaloneTalents);
  }

  async _linkExistingSpecializationTalent(key) {
    const owner = this.item.actor;
    const canManage = () => game.user.isGM && this.isEditable && owner?.isOwner && owner.sheet._manualEditMode
      && this.item.type === 'specialization' && /^talent(?:[0-9]|1\d)$/.test(key) && this.item.system.talents[key]?.name;
    if (!canManage() || this._talentLinkDialogOpen) return;

    const path = `flags.${SYSTEM_ID}.existingTalentSlots`;
    const currentLink = () => this.item.flags?.[SYSTEM_ID]?.existingTalentSlots?.[key];
    const current = currentLink();
    const available = this._specializationLinkChoices(owner)(key);
    if (!current && !available.length) return;
    this._talentLinkDialogOpen = true;
    const localize = key => game.i18n.localize(key);
    try {
      const content = document.createElement('div');
      const hint = document.createElement('p');
      hint.textContent = localize('SWFFG.Advancement.TalentLinkHint');
      content.append(hint);
      const buttons = [];
      if (available.length) {
        const label = document.createElement('label');
        label.textContent = game.i18n.localize('SWFFG.Talent');
        const select = document.createElement('select');
        select.name = 'talentId';
        for (const [index, talent] of available.entries()) {
          const option = document.createElement('option');
          option.value = talent.id;
          option.textContent = available.length === 1 ? talent.name : `${talent.name} (${index + 1})`;
          option.selected = talent.id === current;
          select.append(option);
        }
        label.append(select);
        content.append(label);
        buttons.push({action: 'link', label: localize('SWFFG.Advancement.TalentLinkApply'), icon: 'fa-solid fa-link', default: true,
          callback: (_event, button) => ({id: new FormData(button.form).get('talentId')})});
      }
      if (current) buttons.push({action: 'unlink', label: localize('SWFFG.Advancement.TalentLinkRemove'), icon: 'fa-solid fa-link-slash', callback: () => ({unlink: true})});
      buttons.push({action: 'cancel', label: 'COMMON.Cancel'});
      const chosen = await foundry.applications.api.DialogV2.wait({
        classes: ['starwarsffg', 'themed'],
        window: {title: game.i18n.format('SWFFG.Advancement.TalentLinkTitle', {name: this.item.system.talents[key].name})},
        content,
        buttons,
      });
      if (!chosen?.id && !chosen?.unlink) return;
      await serializeXp(owner, async () => {
        if (!canManage()) return;
        if (currentLink() !== current) return ui.notifications.warn(localize('SWFFG.Advancement.TalentLinkUnavailable'));
        if (chosen.unlink) {
          if (current) await this.item.update({[`${path}.-=${key}`]: null});
        } else if (chosen.id !== current) {
          if (!this._specializationLinkChoices(owner)(key).some(talent => talent.id === chosen.id)) return ui.notifications.warn(localize('SWFFG.Advancement.TalentLinkUnavailable'));
          await this.item.update({[`${path}.${key}`]: chosen.id});
        }
      });
    } finally {
      this._talentLinkDialogOpen = false;
    }
  }

  async _setSpecializationTalent(owner, key, learned, {render = true} = {}) {
    const configure = talent => this._configureCharacteristicTalent(owner, talent.itemId, talent.name, key);
    const changed = await setSpecializationTalent(this.item, owner, key, learned, {render, configure});
    if (!changed) await this.render(false);
    if (changed && !learned) this._characteristicChoicePrompts?.delete(this.item.id + '.' + key);
    return changed;
  }

  async _buySpecializationTalent(key) {
    const owner = this.item.actor;
    const canPurchase = () => this.isEditable && owner?.isOwner && !owner.sheet._manualEditMode;
    if (!canPurchase() || this._talentPurchasePending) return;
    const quote = specializationPurchase(this.item, key);
    if (!quote || quote.reason) {
      if (quote?.reason) ui.notifications.warn(game.i18n.localize(quote.reason));
      return;
    }
    this._talentPurchasePending = true;
    const {name: talent, cost} = quote;
    try {
      const text = document.createElement('p');
      text.textContent = game.i18n.format('SWFFG.Actors.Sheets.Purchase.Talent.ConfirmText', {cost, talent});
      const confirmed = await foundry.applications.api.DialogV2.confirm({
        window: {title: game.i18n.localize('SWFFG.Actors.Sheets.Purchase.Talent.ConfirmTitle')},
        content: text.outerHTML,
        rejectClose: false,
      });
      if (!confirmed) return;
      const configure = entry => this._configureCharacteristicTalent(owner, entry.itemId, entry.name, key);
      const result = await buySpecializationTalent(this.item, key, {canPurchase, configure});
      if (result?.reason) ui.notifications.warn(game.i18n.localize(result.reason));
      await this.render(false);
    } catch (error) {
      ui.notifications.error(game.i18n.format('SWFFG.UI.Item.PurchaseFailed', {name: talent}));
      CONFIG.logger.error('Specialization talent purchase failed', error);
    } finally {
      this._talentPurchasePending = false;
    }
  }

  async _handleItemBuy(event) {
    event.preventDefault();
    event.stopPropagation();
    const action = event.currentTarget.dataset.buyAction;
    if (action === "forcepower-upgrade") {
      await this._buyForcePowerUpgrade(event);
    } else if (action === "signatureability-upgrade") {
      await this._buySignatureAbilityUpgrade(event);
    }
  }

  async _buyForcePowerUpgrade(event) {
    if (!this.isEditable) return;
    const key = event.currentTarget.dataset.upgradeId;
    const {forcePowerUpgradeQuote, purchaseForcePowerUpgrade} = await import('../helpers/force-power-purchases.mjs');
    const quote = forcePowerUpgradeQuote(this.item, key);
    if (!quote || quote.reason) {
      if (quote?.reason) ui.notifications.warn(game.i18n.localize(quote.reason));
      return;
    }
    const text = document.createElement('p');
    text.textContent = game.i18n.format('SWFFG.Actors.Sheets.Purchase.FP.ConfirmText', {cost: quote.cost, upgrade: quote.name});
    new LegacyDialogV2(
      {
        title: game.i18n.localize("SWFFG.Actors.Sheets.Purchase.FP.ConfirmTitle"),
        content: text.outerHTML,
        buttons: {
          done: {
            icon: '<i class="fa-regular fa-circle-up"></i>',
            label: game.i18n.localize("SWFFG.Actors.Sheets.Purchase.ConfirmPurchase"),
            callback: async () => {
              if (!this.isEditable) return;
              try {
                const result = await purchaseForcePowerUpgrade(this.item, quote);
                if (result?.reason) ui.notifications.warn(game.i18n.localize(result.reason));
              } catch (error) {
                ui.notifications.error(game.i18n.format('SWFFG.UI.Item.PurchaseFailed', {name: quote.name}));
                CONFIG.logger.error('Force power upgrade purchase failed', error);
              }
            },
          },
          cancel: {
            icon: '<i class="fas fa-cancel"></i>',
            label: game.i18n.localize("SWFFG.Actors.Sheets.Purchase.CancelPurchase"),
          },
        },
      },
      {
        classes: ["dialog", "starwarsffg"],
      }
    ).render(true);
  }

  async _buySignatureAbilityUpgrade(event) {
    const item = this.item;
    const owner = item.actor;
    const key = event.currentTarget.dataset.upgradeId;
    const upgrade = item.system.upgrades?.[key];
    const cost = treeCost(item, key);
    const checkPurchase = () => {
      if (!this.isEditable || item.type !== 'signatureability' || owner?.type !== 'character'
        || !owner.isOwner || !owner.verifyEditModeIsNotEnabled() || !owner.items.has(item.id)) return false;
      const {open, local} = advancementTree(item, [], {strict: true});
      if (!open.has(key) || local.has(key)) return false;
      if (!affordable(owner, cost)) {
        ui.notifications.warn(game.i18n.localize('SWFFG.Actors.Sheets.Purchase.NotEnoughXP'));
        return false;
      }
      return true;
    };
    if (!checkPurchase()) return;
    const text = document.createElement('p');
    text.textContent = game.i18n.format('SWFFG.Actors.Sheets.Purchase.SA.ConfirmText', {cost, upgrade: upgrade.name});
    new LegacyDialogV2({
      title: game.i18n.localize('SWFFG.Actors.Sheets.Purchase.SA.ConfirmTitle'),
      content: text.outerHTML,
      buttons: {
        done: {
          icon: '<i class="fa-regular fa-circle-up"></i>',
          label: game.i18n.localize('SWFFG.Actors.Sheets.Purchase.ConfirmPurchase'),
          callback: () => serializeXp(owner, async () => {
            if (!checkPurchase()) return;
            try {
              const field = 'system.upgrades.' + key + '.islearned';
              await item.update({[field]: true});
              await debitXp(owner, game.i18n.format('SWFFG.Actors.Sheets.Purchase.SA.LogUpgrade', {
                name: item.name, upgrade: upgrade.name
              }), cost, () => item.update({[field]: false}));
            } catch (error) {
              ui.notifications.error(game.i18n.format('SWFFG.UI.Item.PurchaseFailed', {name: upgrade.name}));
              CONFIG.logger.error('Signature ability upgrade purchase failed', error);
            }
          }),
        },
        cancel: {
          icon: '<i class="fas fa-cancel"></i>',
          label: game.i18n.localize('SWFFG.Actors.Sheets.Purchase.CancelPurchase'),
        },
      },
    }, {classes: ['dialog', 'starwarsffg']}).render(true);
  }

  /* -------------------------------------------- */

  /** @override */
  _updateObject(event, formData) {
    if(this.actor && !this.actor?.verifyEditModeIsNotEnabled()) return;

    return ItemHelpers.itemUpdate.call(this, event, formData);
  }

  /**
   * Shows the popout editor for editing an upgrade on a force power, specialization, or signature ability
   * @param event
   * @returns {Promise<void>}
   * @private
   */
  async _onClickUpgradeEdit(event) {
    if(this.actor && !this.actor?.verifyEditModeIsNotEnabled()) return;

    // pull the item which the edit is on
    const li = $(event.currentTarget);
    const clickedId = li.closest('.talent-block').attr('id');
    const modifierTypes = CONFIG.FFG.allowableModifierTypes;
    const modifierChoices = CONFIG.FFG.allowableModifierChoices;

    if (this.object.type === "forcepower") {
      const clickedType = 'upgrades';
      const parentObject = await fromUuid(this.object.uuid);
      // locate the clicked object on the parent
      let clickedObject = parentObject.system[clickedType][clickedId];
      const data = {
        sourceObject: this.object,
        clickedObject: clickedObject,
        upgradeId: clickedId,
        modifierTypes: modifierTypes,
        modifierChoices: modifierChoices,
      }
      new forcePowerEditor(data).render(true);
    } else if (this.object.type === "signatureability") {
      const clickedType = 'upgrades';
      const parentObject = await fromUuid(this.object.uuid);
      // locate the clicked object on the parent
      let clickedObject = parentObject.system[clickedType][clickedId];
      const data = {
        sourceObject: this.object,
        clickedObject: clickedObject,
        upgradeId: clickedId,
        modifierTypes: modifierTypes,
        modifierChoices: modifierChoices,
      }
      new forcePowerEditor(data).render(true);
    }
  }

  /**
   * Used to allow connecting, combining, or split upgrades within a force power, specialization, and signature ability
   * @param event
   * @returns {Promise<*>}
   * @private
   */
  async _onClickTalentControl(event) {
    event.preventDefault();
    if(this.actor && !this.actor?.verifyEditModeIsNotEnabled()) return;

    const a = event.currentTarget;
    const action = a.dataset.action;
    const key = a.dataset.key;

    let attrs = this.object.system.upgrades;
    let itemType = "upgrades";

    if ($(a).parents(".specialization-talent").length > 0) {
      attrs = this.object.system.talents;
      itemType = "talents";
    }


    if (action === "edit") {
      const currentValue = $(`input[name='data.isEditing']`).val() == "true";
      $(`input[name='data.isEditing']`).val(!currentValue);

      $(".talent-grid").toggleClass("talent-disable-edit");
      $(".talent-uplink-connections").toggleClass("talent-disable-edit");
      await this._onSubmit(event);
    }

    if (action === "combine") {
      const nextKey = `upgrade${parseInt(key.replace("upgrade", ""), 10) + 1}`;
      const nextNextKey = `upgrade${parseInt(key.replace("upgrade", ""), 10) + 2}`;
      const nextNextNextKey = `upgrade${parseInt(key.replace("upgrade", ""), 10) + 3}`;

      if (!attrs[key].size || attrs[key].size === "single") {
        if (attrs[nextKey].size === "double") {
          $(`input[name='data.upgrades.${key}.size']`).val("triple");
        } else if (attrs[nextKey].size === "triple") {
          $(`input[name='data.upgrades.${key}.size']`).val("full");
        } else {
          $(`input[name='data.upgrades.${key}.size']`).val("double");
        }

        $(`input[name='data.upgrades.${nextKey}.visible']`).val("false");
      } else if (attrs[key].size === "double") {
        if (attrs[nextNextKey].size === "double") {
          $(`input[name='data.upgrades.${key}.size']`).val("full");
        } else {
          $(`input[name='data.upgrades.${key}.size']`).val("triple");
        }
        $(`input[name='data.upgrades.${nextKey}.visible']`).val("false");
        $(`input[name='data.upgrades.${nextNextKey}.visible']`).val("false");
      } else {
        $(`input[name='data.upgrades.${key}.size']`).val("full");
        $(`input[name='data.upgrades.${nextKey}.visible']`).val("false");
        $(`input[name='data.upgrades.${nextNextKey}.visible']`).val("false");
        $(`input[name='data.upgrades.${nextNextNextKey}.visible']`).val("false");
      }
      await this._onSubmit(event);
    }

    if (action === "split") {
      const nextKey = `upgrade${parseInt(key.replace("upgrade", ""), 10) + 1}`;
      const nextNextKey = `upgrade${parseInt(key.replace("upgrade", ""), 10) + 2}`;

      if (attrs[key].size === "double") {
        $(`input[name='data.upgrades.${key}.size']`).val("single");
        $(`input[name='data.upgrades.${nextKey}.visible']`).val(true);
        $(`input[name='data.upgrades.${nextKey}.size']`).val("single");
      } else if (attrs[key].size === "triple") {
        $(`input[name='data.upgrades.${key}.size']`).val("double");
        $(`input[name='data.upgrades.${nextNextKey}.visible']`).val(true);
        $(`input[name='data.upgrades.${nextNextKey}.size']`).val("single");
      } else {
        $(`input[name='data.upgrades.${key}.size']`).val("double");
        $(`input[name='data.upgrades.${nextNextKey}.visible']`).val(true);
        $(`input[name='data.upgrades.${nextNextKey}.size']`).val("double");
      }
      await this._onSubmit(event);
    }

    if (action === "link-top") {
      if ($(".talent-disable-edit").length === 0) {
        const linkid = a.dataset.linknumber;

        const currentValue = $(`input[name='data.${itemType}.${key}.links-top-${linkid}']`).val() == "true";
        $(`input[name='data.${itemType}.${key}.links-top-${linkid}']`).val(!currentValue);

        await this._onSubmit(event);
      }
    }

    if (action === "link-right") {
      if ($(".talent-disable-edit").length === 0) {
        const currentValue = $(`input[name='data.${itemType}.${key}.links-right']`).val() == "true";
        $(`input[name='data.${itemType}.${key}.links-right']`).val(!currentValue);

        await this._onSubmit(event);
      }
    }

    if (action === "img") {
      const fp = new foundry.applications.apps.FilePicker({
        type: "image",
        callback: async (path) => {
          await this.object.update({img: path});
          },
          top: this.position.top + 40,
          left: this.position.left + 10,
        });
        return fp.browse();
    }

    if (action === "uplink") {
      if ($(".talent-disable-edit").length === 0) {
        const linkid = a.dataset.key;
        const inputElement = $(`input[name='data.uplink_nodes.${linkid}']`);
        const currentValue = inputElement.val() === "true";
        inputElement.val(!currentValue);
        await this._onSubmit(event);
      }
    }
  }

  _onPopoutEditor(event) {
    event.preventDefault();
    if (!this.isEditable) return;
    const a = event.currentTarget.parentElement;
    const label = a.dataset.label;
    const key = a.dataset.target;

    const parent = $(a.parentElement);
    const parentPosition = $(parent).offset();

    const windowHeight = parseInt($(parent).height(), 10) + 100 < 400 ? 400 : parseInt($(parent).height(), 10) + 100;
    const windowWidth = parseInt($(parent).width(), 10) < 320 ? 320 : parseInt($(parent).width(), 10);
    const windowLeft = parseInt(parentPosition.left, 10);
    const windowTop = parseInt(parentPosition.top, 10);

    const hasDistinctLabel = label?.trim() && label.trim() !== this.object.name.trim();
    const title = game.i18n.format(hasDistinctLabel ? 'SWFFG.Editor.ForField' : 'SWFFG.Editor.ForDocument', {
      name: this.object.name, label,
    });

    new PopoutEditor(this.object, {
      name: key,
      title: title,
      height: windowHeight,
      width: windowWidth,
      left: windowLeft,
      top: windowTop,
    }).render(true);
  }

  _canDragStart(_selector) {
    return this.options.editable && this.object.isOwner;
  }

  _canDragDrop(_selector) {
    return this.isEditable;
  }

  importItemFromCollection(collection, entryId) {
    const pack = game.packs.get(collection);
    if (pack.documentName !== "Item") return;
    return pack.getDocument(entryId);
  }

  async _onDropTalentToSpecialization(event) {
    let data;
    const specialization = this.object;
    const li = event.currentTarget;
    const talentId = $(li).attr("id");

    try {
      data = JSON.parse(event.dataTransfer.getData("text/plain"));
      if (data.type !== "Item") return;
    } catch {
      return false;
    }
    // as of v10, "id" is not passed in - instead, "uuid" is. Let's use the Foundry API to get the item Document from the uuid.
    let itemObject = await fromUuid(data.uuid);

    if (!itemObject) return;

    if (itemObject.type === "talent") {
      itemObject = await ItemHelpers.uniqueAttrs(itemObject);
      $(li).find(`input[name='data.talents.${talentId}.name']`).val(itemObject.name);
      $(li).find(`input[name='data.talents.${talentId}.activation']`).val(itemObject.system.activation.value);
      $(li).find(`input[name='data.talents.${talentId}.activationLabel']`).val(itemObject.system.activation.label);
      $(li).find(`input[name='data.talents.${talentId}.isRanked']`).val(itemObject.system.ranked);
      $(li).find(`input[name='data.talents.${talentId}.isForceTalent']`).val(itemObject.system.isForceTalent);
      $(li).find(`input[name='data.talents.${talentId}.isConflictTalent']`).val(itemObject.system.isConflictTalent);
      $(li).find(`input[name='data.talents.${talentId}.itemId']`).val(itemObject.id);
      $(li).find(`input[name='data.talents.${talentId}.pack']`).val(itemObject.pack);

      const fields = $(li).find(`input[name='data.talents.${talentId}.name']`).parent();
      Object.keys(itemObject.system.attributes).forEach((attr) => {
        const a = itemObject.system.attributes[attr];
        $(fields).append(`<input class="talent-hidden" type="text" name="data.talents.${talentId}.attributes.${attr}.key" value="${attr}" />`);
        $(fields).append(`<input class="talent-hidden" type="text" name="data.talents.${talentId}.attributes.${attr}.value" value="${a.value}" />`);
        $(fields).append(`<input class="talent-hidden" type="text" name="data.talents.${talentId}.attributes.${attr}.modtype" value="${a.modtype}" />`);
        $(fields).append(`<input class="talent-hidden" type="text" name="data.talents.${talentId}.attributes.${attr}.mod" value="${a.mod}" />`);
      });

      // check to see if the talent already has a reference to the specialization
      if (!itemObject.system.trees.includes(specialization.id)) {
        // the talent doesn't already have the reference, add it
        let tree = itemObject.system.trees;
        tree.push(specialization.id);

      }

      const updateData = {
        system: {
          talents: {
            [talentId]: {
              // these are cloned to avoid local-only clobbers to the dropped object
              description: foundry.utils.deepClone(itemObject.system.description),
              attributes: foundry.utils.deepClone(itemObject.system.attributes),
              isRanked: itemObject.system.ranks.ranked,
              isForceTalent: itemObject.system.isForceTalent,
              isConflictTalent: itemObject.system.isConflictTalent,
            },
          },
        },
      };

      // build a list of existing active effects and attributes so we can delete them
      const existingAttrs = specialization.system.talents[talentId].attributes || {};
      const existingEffects = specialization.getEmbeddedCollection("ActiveEffect");
      const toDelete = [];
      for (const attr of Object.keys(existingAttrs)) {
        updateData.system.talents[talentId].attributes[attr] = deleteDataField();
        const matchingEffect = existingEffects.find(ae => ae.name === attr);
        if (matchingEffect) {
          toDelete.push(matchingEffect.id);
        }
      }

      await this._onSubmit(event);
      await specialization.update(updateData);
      // actually delete any already-existing AEs on the same talent slot
      await specialization.deleteEmbeddedDocuments("ActiveEffect", toDelete);

      await transferItemEffects(this.object, itemObject);

      this.render(true);
    }
  }

  _updateSpecializationTalentReference(specializationTalentItem, talentItem) {
    
    specializationTalentItem.name = talentItem.name;
    specializationTalentItem.description = talentItem.system.description;
    specializationTalentItem.activation = talentItem.system.activation.value;
    specializationTalentItem.activationLabel = talentItem.system.activation.label;
    specializationTalentItem.isRanked = talentItem.system.ranks.ranked;
    specializationTalentItem.isForceTalent = talentItem.system.isForceTalent;
    specializationTalentItem.isConflictTalent = talentItem.system.isConflictTalent;
    specializationTalentItem.attributes = talentItem.system.attributes;
  }

  async _onDropItem(event, options = {}) {
    if (this.isEditable === false) return false;
    let data;
    try {
      data = JSON.parse(event.dataTransfer.getData("text/plain"));
      if (data.type !== "Item") return;
    } catch {
      return false;
    }

    return this._applyDroppedItem(await fromUuid(data.uuid), options);
  }

  async _applyDroppedItem(source, options) {
    if (this.isEditable === false || !source) return false;
    const result = await applyItemAttachment(this.object, source, options);
    if (result?.reason) ui.notifications.warn(game.i18n.format(result.reason, {remaining: result.remaining}));
  }

  /**
   * Handles dragging specializations and signature abilities to the career sheet.
   * This is used for purchasing (in order to determine which specializations are career specializations)
   * @param event
   * @returns {Promise<boolean>}
   * @private
   */
  async _onDragItemCareer(event) {
    let data;

    try {
      data = JSON.parse(event.dataTransfer.getData("text/plain"));
      if (data.type !== "Item") return;
    } catch {
      return false;
    }

    // as of v10, "id" is not passed in - instead, "uuid" is. Let's use the Foundry API to get the item Document from the uuid.
    const itemObject = await fromUuid(data.uuid);

    if (!itemObject) return;

    if (itemObject.type === "specialization") {
      await this.object.update({system: {specializations: {[itemObject.id]: {name: itemObject.name, source: itemObject.uuid, id: itemObject.id}}}});
    } else if (itemObject.type === "signatureability") {
      await this.object.update({system: {signatureabilities: {[itemObject.id]: {name: itemObject.name, source: itemObject.uuid, id: itemObject.id}}}});
    }
  }

  /**
   * Handles dragging talents to the species sheet.
   * @param event
   * @returns {Promise<boolean>}
   */
  async onDropItemToSpecies(event) {
    let data;

    try {
      data = JSON.parse(event.dataTransfer.getData("text/plain"));
      if (data.type !== "Item") return;
    } catch {
      return false;
    }

    // as of v10, "id" is not passed in - instead, "uuid" is. Let's use the Foundry API to get the item Document from the uuid.
    const itemObject = await fromUuid(data.uuid);

    if (!itemObject) return;

    if (itemObject.type === "talent") {
      await this.object.update({system: {talents: {[itemObject.id]: {name: itemObject.name, source: itemObject.uuid, id: itemObject.id}}}});
    } else if (itemObject.type === "ability") {
      await this.object.update({system: {abilities: {[itemObject.id]: {name: itemObject.name, system: {description: itemObject.system.description}}}}});
    }
    await transferItemEffects(this.object, itemObject);
  }

  async _onDragItemStart(_event) {}

  /**
   * Remove an talent from a species item
   * @param item - the item data for the talent to be removed
   * @param event - the event data from the onclick event
   * @returns {Promise<void>}
   * @private
   */
  async _deleteTalent(item, event) {
    event.preventDefault();
    event.stopPropagation();
    const li = $(event.currentTarget);
    const deleteId = li.data("item-id");
    delete this.item.system.talents[deleteId];
    await this.item.update({
      system: {
        talents: {
          [deleteId]: deleteDataField()
        },
      },
    });
    await this.render();
  }

  /**
   * Remove an ability from a species item
   * @param item - the item data for the ability to be removed
   * @param event - the event data from the onclick event
   * @returns {Promise<void>}
   * @private
   */
  async _deleteAbility(item, event) {
    event.preventDefault();
    event.stopPropagation();
    const li = $(event.currentTarget);
    const deleteId = li.data("item-id");
    delete this.item.system.abilities[deleteId];
    await this.item.update({
      system: {
        abilities: {
          [deleteId]: deleteDataField()
        },
      },
    });
    await this.render();
  }

   /**
   * Display details of an ability embedded in a species.
   * @private
   */
  async _itemDisplayDetails(item, event, itemDetails) {
    event.preventDefault();
    let li = $(event.currentTarget);

    // Toggle summary
    if (li.hasClass("expanded")) {
      let details = li.children(".item-details");
      details.slideUp(200, () => details.remove());
    } else {
      let div = $(`<div class="item-details">${await PopoutEditor.renderDiceImages(itemDetails.description, this.item)}</div>`);
      li.append(div.hide());
      $(div)
        .find(".rollSkillDirect")
        .on("click", async (event) => {
          event.preventDefault();
          event.stopPropagation();

          let data = event.currentTarget.dataset;
          if (data) {
            let sheet = await this.getData();
            let skill = sheet.data.skills[data["skill"]];
            let characteristic = sheet.data.characteristics[skill.characteristic];
            let difficulty = data["difficulty"];
            await DiceHelpers.rollSkillDirect(skill, characteristic, difficulty, sheet);
          }
        });

      div.slideDown(200);
    }
    li.toggleClass("expanded");
  }

  /**
   * Currently copy-pasted from _forcePowerDisplayDetails; used to render an inline description of a clicked item
   * @param desc
   * @param event
   * @returns {Promise<void>}
   * @private
   */
  async _itemDisplayDesc(desc, event) {
    event.preventDefault();
    let li = $(event.currentTarget);

    // Toggle summary
    if (li.hasClass("expanded")) {
      let details = li.children(".item-details");
      details.slideUp(200, () => details.remove());
    } else {
      let description = desc;
      if (li.data("item-type") === "itemattachment") {
        const attachment = this.item.system.itemattachment?.[li.data("item-index")];
        if (!attachment) return;
        description = attachmentDescription(attachment);
      }
      let div = $(`<div class="item-details">${await foundry.applications.ux.TextEditor.enrichHTML(description)}</div>`);
      li.append(div.hide());
      div.slideDown(200);
    }
    li.toggleClass("expanded");
  }
}
