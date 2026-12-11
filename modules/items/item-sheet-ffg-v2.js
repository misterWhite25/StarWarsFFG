import {openKitWorkshop} from '../helpers/kit-workshop-catalogue.js';
import {isCompendiumDocument, prepareLegacySheetContext, revealSheetFrame} from '../applications/legacy-sheet-layout.js';
import {installBookTreeConnections} from '../helpers/book-tree-presentation.js';
import { activateSheetPortrait, activateEquipmentImagePreview } from "../helpers/sheet-portrait.js";
import { ItemSheetFFG } from "./item-sheet-ffg.js";

const { ItemSheetV2 } = foundry.applications.sheets;
const { HandlebarsApplicationMixin } = foundry.applications.api;

/** ApplicationV2 and Handlebars host for the Star Wars FFG item sheet. */
export class ItemSheetFFGV2 extends HandlebarsApplicationMixin(ItemSheetV2) {
  static DEFAULT_OPTIONS = {
    classes: ["starwarsffg", "sheet", "item", "v2", "themed"],
    editable: true,
    actions: {
      ffgKitCatalogue: ItemSheetFFGV2.kitCatalogueAction,
      ffgEditWeaponDescription: ItemSheetFFGV2.editWeaponDescription,
    },
    position: { width: 550, height: 650 },
    window: { resizable: true },
    form: {
      closeOnSubmit: false,
      submitOnChange: true,
      handler: ItemSheetFFGV2._onSubmitForm,
    },
  };

  static PARTS = {
    sheet: {
      template: "systems/starwarsffg/templates/items/ffg-gear-sheet.html",
      root: true,
      scrollable: [".sheet-body", ".tab"],
    },
  };

  constructor(options, ...args) {
    super(options, ...args);
    this._tabs = [];
  }

  async close(options = {}) {
    this._bookTreeObserver?.disconnect();
    const result = await super.close(options);
    // Keep the selected tab during edits, but start at the first tab on reopening.
    if (!this.rendered) this._sheetTab = undefined;
    return result;
  }

  get object() { return this.document; }

  get template() {
    return `systems/starwarsffg/templates/items/ffg-${this.item.type}-sheet.html`;
  }

  get isEditable() {
    return !isCompendiumDocument(this.item) && super.isEditable && !this.item.flags.readonly && this.options.editable !== false;
  }

  *_headerControlButtons() {
    // Run all native/module hooks before placing system controls last.
    const controls = Array.from(super._headerControlButtons());
    this._ffgSystemHeaderLabels = new Set(controls
      .filter(control => control.action?.startsWith("ffg")).map(control => control.label));
    yield* controls.filter(control => !control.action?.startsWith('ffg'));
    yield* controls.filter(control => control.action?.startsWith('ffg'));
  }

  *_headerControlContextEntries() {
    for (const entry of super._headerControlContextEntries()) {
      yield {...entry, group: this._ffgSystemHeaderLabels.has(entry.label) ? 'starwarsffg-header' : (entry.group ?? 'standard-header')};
    }
  }

  _getHeaderControls() {
    const controls = super._getHeaderControls();
    if (isCompendiumDocument(this.document)) {
      return controls.filter(({action}) => !["configureSheet", "configureOwnership"].includes(action));
    }
    controls.unshift({
      action: "ffgSheetOptions",
      icon: "fas fa-wrench",
      label: game.i18n.localize("SWFFG.SheetOptions"),
      visible: this.isEditable && ["gear", "weapon", "armour"].includes(this.item.type),
      onClick: () => this.sheetoptions?.handler(),
    });
    return controls;
  }

  _getFrameButtons(options) {
    const buttons = super._getFrameButtons(options);
    if (this.isEditable && this.item.isOwner && ["weapon", "shipweapon", "armour"].includes(this.item.type)) {
      buttons.push({action: "ffgKitCatalogue", icon: "fa-solid fa-toolbox", label: "SWFFG.KitWorkshop.FindKits"});
    }
    return buttons;
  }

  static async editWeaponDescription() {
    if (!this.isEditable || !this.item.isOwner || !["weapon", "shipweapon"].includes(this.item.type)) return;
    try {
      const {default: PopoutEditor} = await import('../popout-editor.js');
      await new PopoutEditor(this.item, {
        name: "system.description",
        title: game.i18n.format("SWFFG.Editor.ForField", {
          name: this.item.name,
          label: game.i18n.localize("SWFFG.TabDescription"),
        }),
        width: 540,
        height: 420,
      }).render(true);
    } catch (error) {
      ui.notifications.error(error.message);
    }
  }

  static async kitCatalogueAction() {
    try {
      await openKitWorkshop(this);
    } catch (error) {
      ui.notifications.error(error.message);
    }
  }

  _configureRenderParts(options) {
    const parts = super._configureRenderParts(options);
    parts.sheet.template = this.template;
    return parts;
  }

  _prepareContext(options={}) {
    return prepareLegacySheetContext(this, options, ItemSheetFFG.prototype.getData);
  }

  _preSyncPartState(partId, newElement, priorElement, state) {
    super._preSyncPartState(partId, newElement, priorElement, state);
    if (partId !== 'sheet' || this.item.type !== 'specialization') return;
    state.ffgActiveTab = this._sheetTab ?? priorElement.querySelector('.sheet-body > .tab.active[data-tab]')?.dataset.tab
      ?? newElement.querySelector('.sheet-tabs [data-tab]')?.dataset.tab;
    state.scrollPositions.unshift(['', priorElement.scrollTop, priorElement.scrollLeft]);

    const focus = priorElement.querySelector(':focus');
    const control = ['data-manual-talent', 'data-link-existing-talent', 'data-buy-talent'].find(attribute => focus?.hasAttribute(attribute));
    const key = focus?.closest('.specialization-talent')?.id;
    if (control && key) state.focus = `#${CSS.escape(key)} [${control}]`;
  }

  _syncPartState(partId, newElement, priorElement, state) {
    // Foundry restores scroll before the legacy tab controller binds.
    if (partId === 'sheet' && state.ffgActiveTab) {
      for (const tab of newElement.querySelectorAll('.sheet-body > .tab[data-tab], .sheet-tabs [data-tab]')) {
        tab.classList.toggle('active', tab.dataset.tab === state.ffgActiveTab);
      }
    }
    super._syncPartState(partId, newElement, priorElement, state);
  }

  _replaceHTML(result, content, options) {
    super._replaceHTML(result, content, options);
    if (result.sheet && this.item.type === 'specialization') installBookTreeConnections(this);
  }

  async _renderFrame(options) {
    const frame=await super._renderFrame(options);
    frame.classList.add('ffg-sheet-pending');
    frame.classList.toggle('ffg-compendium-preview', isCompendiumDocument(this.item));
    frame.classList.toggle('ffg-specialization-tree',this.item.type==='specialization');
    return frame;
  }

  async _postRender(context,options) {
    await super._postRender(context,options);
    revealSheetFrame(this, options);
  }

  async getData(options={}) { return this._prepareContext(options); }

  async _onRender(context, options) {
    await super._onRender(context, options);
    activateSheetPortrait(this);
    activateEquipmentImagePreview(this);
    if (this.item.type === 'talent' || (this.item.type === 'specialization' && this.item.actor?.isOwner)) {
      const {annotateTalentMechanisms} = await import('../helpers/talent-summary.js');
      annotateTalentMechanisms(this);
    }
    this.element?.classList?.toggle('ffg-specialization-tree', this.item.type === 'specialization');
    this.element?.classList?.toggle('ffg-book-editing', this.item.type === 'specialization' && this.isEditable && context.data?.isEditing === true);
    const html = $(this.element);
    ItemSheetFFG.prototype._activateFFGListeners.call(this, html);
    this._activateLegacyTabs(html);
  }

  _activateLegacyTabs(html) {
    const nav = html.find(".sheet-tabs");
    nav.find("[data-tab]").off("click.ffg-v2-tabs").on("click.ffg-v2-tabs", event => {
      event.preventDefault();
      event.stopImmediatePropagation();
      const tab = event.currentTarget.dataset.tab;
      this._sheetTab = tab;
      this._tabs?.[0]?.activate(tab);
      nav.find("[data-tab]").removeClass("active");
      $(event.currentTarget).addClass("active");
      html.find(".sheet-body > .tab[data-tab]").removeClass("active");
      html.find(`.sheet-body > .tab[data-tab="${tab}"]`).addClass("active");
    });
  }

  render(force={}, options={}) {
    if (typeof force === "boolean") return super.render({ ...options, force });
    return super.render(force ?? {});
  }

  async _onSubmit(event) {
    if (this.form?.reportValidity() === false) return;
    event?.preventDefault();
    const formData = new foundry.applications.ux.FormDataExtended(this.form);
    return this.constructor._onSubmitForm.call(this, event, this.form, formData);
  }

  static async _onSubmitForm(event, _form, formData) {
    if (!this.isEditable) return;
    const updateData={...formData.object};
    return this._updateObject(event, updateData);
  }
}

const v2Lifecycle = new Set(["constructor", "activateListeners", "getData", "render", "_onSubmit"]);
for (const name of Object.getOwnPropertyNames(ItemSheetFFG.prototype)) {
  if (v2Lifecycle.has(name) || Object.hasOwn(ItemSheetFFGV2.prototype, name)) continue;
  Object.defineProperty(ItemSheetFFGV2.prototype, name, Object.getOwnPropertyDescriptor(ItemSheetFFG.prototype, name));
}
