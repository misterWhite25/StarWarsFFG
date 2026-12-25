import { SYSTEM_ID, SYSTEM_PATH } from "../system-id.mjs";
import {openKitWorkshop} from '../helpers/kit-workshop-catalogue.js';
import {isVehicleKit, modificationOptions, stowVehicleKit, vehicleHardpoints, workshopState} from '../helpers/kit-workshop.js';
import {localizeSystem} from "../helpers/system-localization.mjs";
import {captureCombatRefresh,refreshCombatStats} from '../helpers/combat-sheet-refresh.mjs';
import {activateVehicleDefenseImage} from '../helpers/vehicle-defense-image.mjs';
import {activateVehicleMinionGroup} from '../helpers/vehicle-minion-ui.mjs';
import {vehicleMinionGroup} from '../helpers/vehicle-minion-group.mjs';
import {activateAutoCrew} from '../helpers/auto-crew-ui.mjs';
import {actorSheetType, supportsVehiclePlan} from '../helpers/actor-types.mjs';
import DiceHelpers from "../helpers/dice-helpers.js";
import {renderActorCampField} from '../helpers/actor-camp-sheet.mjs';
import {prepareGroundMovement} from "../helpers/ground-movement-sheet.mjs";
import {renderReviewedTalentControls} from "../helpers/reviewed-talent-ui.js";
import {renderCharacterCredits} from "../helpers/character-credit-balance.mjs";
import {characterPdfHeaderControl} from "../helpers/character-pdf-ui.mjs";
import {prepareCombatSheet,fitCombatSheet,resizeActorSheet} from "../helpers/combat-sheet.mjs";
import {prepareVehiclePlanButton,configureVehiclePlan} from "../helpers/vehicle-plan-action.mjs";
import {sheetHeaderButtons, sheetHeaderEntries, isCompendiumDocument, prepareLegacySheetContext, renderPanelWhenActive, revealSheetFrame} from '../applications/legacy-sheet-layout.js';
import {basePlanAction,basePlanContext} from '../helpers/base-plan.mjs';
import {baseGalleryAction, baseGalleryContext} from '../helpers/base-gallery.mjs';
import {activateHomesteadFields} from '../helpers/homestead-fields.js';
import {vehicleMaintenance,applyVehicleMaintenanceEdit} from '../helpers/vehicle-maintenance.js';
import {renderVehicleMalfunctions,vehicleMalfunctionAction} from '../helpers/vehicle-malfunctions.js';
import {renderVehicleLogbook,activateVehicleLogbook} from '../helpers/vehicle-logbook.js';
import {prepareVehicleOwners,dropVehicleOwner,activateVehicleOwners} from '../helpers/vehicle-owners.js';
import {vehicleConsumables, applyConsumableStockEdit, vehicleFuel, applyVehicleFuelEdit} from '../helpers/vehicle-consumables.js';
import {isPossession} from '../helpers/inventory-location.js';
import {activateInventoryPossessions,dropPossession} from '../helpers/inventory-possessions.js';
import {showEquipmentSummary} from "../helpers/equipment-summary.js";
import {showCalculationDetails} from "../helpers/stat-calculation-dialog.js";
import {canEditIdentity, observeIdentityLists} from "../helpers/character-identity.mjs";
import {showStatRecalculation, startingScoreFields, startingScoreUpdate} from "../helpers/stat-recalculation.js";
import {annotateTalentMechanisms, showTalentSummary, hasSummaryTalents} from "../helpers/talent-summary.js";
import { activateSheetPortrait, activateInventoryImagePreview } from "../helpers/sheet-portrait.js";
import { ActorSheetFFG } from "./actor-sheet-ffg.js";

const { ActorSheetV2 } = foundry.applications.sheets;
const { HandlebarsApplicationMixin } = foundry.applications.api;

const defaultActorSheetSize = () => ({
  width: Math.min(1000, Math.floor(window.innerWidth * 0.9)),
  height: Math.min(1150, Math.floor(window.innerHeight * 0.9))
});

/** ApplicationV2 and Handlebars host for the Star Wars FFG actor sheet. */
export class ActorSheetFFGV2 extends HandlebarsApplicationMixin(ActorSheetV2) {
  static DEFAULT_OPTIONS = {
    classes: ["starwarsffg", "sheet", "actor", "v2", "themed"],
    editable: true,
    actions: {
      baseGallery: baseGalleryAction, basePlan: basePlanAction, vehicleMalfunction: vehicleMalfunctionAction,
      ffgKitCatalogue: ActorSheetFFGV2.kitWorkshopAction,
      ffgKitDelete: ActorSheetFFGV2.kitWorkshopAction,
      ffgKitModify: ActorSheetFFGV2.kitWorkshopAction,
    },
    position: { width: 710, height: 650 },
    window: { resizable: true },
    form: {
      closeOnSubmit: false,
      submitOnChange: true,
      handler: ActorSheetFFGV2._onSubmitForm,
    },
  };

  static PARTS = {
    sheet: {
      template: `${SYSTEM_PATH}/templates/actors/ffg-character-sheet.html`,
      root: true,
      scrollable: [".sheet-body", ".tab"],
    },
  };

  constructor(options, ...args) {
    // Comfortable default dimensions, capped to fit smaller viewports.
    const {width, height} = defaultActorSheetSize();
    super({
      ...options,
      position: { width, height, ...options?.position },
    }, ...args);
    // The legacy context builder reads these values on every render.
    this.sheetWidth = this.position.width;
    this.sheetHeight = this.position.height;
    this._filters = { skills: new Set() };
    this._sheetTab = undefined;
    this._tabs = [];
    this.pools = new Map();
  }

  resetDefaultSize() {
    if(this._ffgCombatMode){void fitCombatSheet(this);return;}
    void resizeActorSheet(this,defaultActorSheetSize());
  }

  _configureRenderOptions(options) {
    if(options.isFirstRender && ['vehicle','character','minion','rival','nemesis'].includes(this.actor.type)) {
      // A fresh opening starts at the normal size. Explicit layouts, including
      // the compact sheet alongside a ship plan, keep their requested dimensions.
      options.position = {...defaultActorSheetSize(), ...options.position};
      this.sheetWidth = options.position.width;
      this.sheetHeight = options.position.height;
    }
    super._configureRenderOptions(options);
  }

  async _onDrop(event) {
    if(this.actor.flags?.[SYSTEM_ID]?.npcVehicle?.version===1){
      let data;try{data=JSON.parse(event.dataTransfer.getData('text/plain'));}catch { /* Non-JSON drops continue through the standard drop handlers. */ }
      if(['Actor','Token'].includes(data?.type)){ui.notifications.warn(localizeSystem("SWFFG.UI.Operations.SimplifiedStations"));return;}
    }
    if(await dropVehicleOwner(this,event))return;
    return super._onDrop(event);
  }

  // V2 supplies an Item document; the FFG handler still consumes drag data.
  async _onDropItem(event, item) {
    if (!this.isEditable || !this.actor.isOwner) return false;
    if (this.actor.type === 'vehicle' && item?.documentName === 'Item' && isVehicleKit(item) && item.parent !== this.actor) {
      if (this._manualEditMode || !this.actor.verifyEditModeIsNotEnabled()) return false;
      try {
        if (game.user.isGM && event.target?.closest?.('.tab[data-tab="items"]')) await stowVehicleKit(this.actor, item, {copy: true});
        else {
          await openKitWorkshop(this, {source: item});
        }
      } catch (error) {
        ui.notifications.error(error.message);
      }
      return false;
    }
    if(item?.documentName==='Item'&&await dropPossession(this,event,item))return false;
    const data = item?.documentName === "Item" ? item.toDragData() : item;
    return ActorSheetFFG.prototype._onDropItem.call(this, event, data);
  }

  static async kitWorkshopAction(_event, target) {
    if (this.actor.type !== 'vehicle' || !this.isEditable || !this.actor.isOwner || this._manualEditMode) return;
    try {
      const item = this.actor.items.get(target.dataset.itemId);
      if (target.dataset.action === 'ffgKitDelete') {
        if (target.disabled) return;
        target.disabled = true;
        try {
          const {deleteWorkshopKit} = await import('../helpers/kit-workshop-ui.js');
          await deleteWorkshopKit(this, item);
        } finally {
          target.disabled = false;
        }
      } else if (target.dataset.action === 'ffgKitModify') {
        const {openWorkshopMod} = await import('../helpers/kit-workshop-ui.js');
        await openWorkshopMod(this, item);
      } else await openKitWorkshop(this, {type: target.dataset.kitType});
    } catch (error) {
      ui.notifications.error(error.message);
    }
  }

  async _onDropItemCreate(data) {
    if (!this.isEditable || !this.actor.isOwner) return [];
    return this.actor.createEmbeddedDocuments("Item", Array.isArray(data) ? data : [data]);
  }

  async close(options = {}) {
    await this._triggeredTalentsWindow?.close();
    this._triggeredTalentsWindow = undefined;
    const result = await super.close(options);
    if (!this.rendered) {
      this._identityObserver?.disconnect();
      this._identityObserver = null;
      this._ffgCombatRefresh = null;
    }
    // Keep the selected tab during edits, but start at the first tab on reopening.
    if (!this.rendered) {this._sheetTab=undefined;this._ffgCombatMode=false;this._ffgCombatAllSkills=false;this._ffgCombatAllWeapons=false;this._ffgCombatAllTalents=false;}
    return result;
  }

  get object() { return this.document; }
  get isEditable() { return !isCompendiumDocument(this.actor) && super.isEditable; }

  _onPosition(position) {
    super._onPosition(position);
    if (this.minimized) return;
    this.sheetWidth = position.width;
    this.sheetHeight = position.height;
  }

  get title() {
    if (!this.actor.isToken) return this.actor.name;
    return `[${game.i18n.localize("DOCUMENT.Token")}] ${this.actor.name}`;
  }

  *_headerControlButtons() {
    yield* sheetHeaderButtons(this, super._headerControlButtons());
  }

  *_headerControlContextEntries() {
    yield* sheetHeaderEntries(this, super._headerControlContextEntries());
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
      visible: this.isEditable,
      onClick: () => this.sheetoptions?.handler(),
    });
    if (this.actor.type === "character") {
      controls.splice(1, 0, {
        action: "ffgCalculationDetails", icon: "fas fa-calculator",
        label: game.i18n.localize("SWFFG.UI.Actor.CalculationDetails"),
        onClick: () => showCalculationDetails(this.actor),
      });
      if (this.isEditable && this.actor.isOwner) controls.splice(2, 0, {
        action: "ffgRecalculateStats", icon: "fas fa-arrows-rotate",
        label: game.i18n.localize("SWFFG.UI.Recalculate.Title"),
        onClick: () => showStatRecalculation(this),
      });
      if (this.isEditable && this.actor.isOwner && this.actor.items.some(item => item.type === 'specialization')) {
        controls.splice(3, 0, {
          action: "ffgRefreshTrees", icon: "fas fa-book-open",
          label: game.i18n.localize("SWFFG.UI.RefreshTrees.Title"),
          onClick: async () => (await import('../helpers/refresh-trees.js')).refreshTrees(this),
        });
      }
    }
    if(this.actor.type==='character') controls.push({action:'ffgCreationGuide',icon:'fas fa-graduation-cap',label:game.i18n.localize("SWFFG.UI.Actor.CreationAndXP"),onClick:async()=>{const {showCreationGuide}=await import('../helpers/creation-guide.js');return showCreationGuide(this.actor);}});
    const pdfControl = characterPdfHeaderControl(this);
    if (pdfControl) controls.push(pdfControl);
    if(supportsVehiclePlan(this.actor)&&!this.actor.isToken&&!this.actor.pack) controls.push({action:'ffgVehiclePlanSettings',icon:'fas fa-map',label:game.i18n.localize("SWFFG.UI.Actor.ConfigureInteriorPlan"),visible:this.isEditable,onClick:()=>configureVehiclePlan(this)});
    const detachIndex = controls.findIndex(control => control.action === "detach");
    if (detachIndex > 0) controls.unshift(controls.splice(detachIndex, 1)[0]);
    return controls;
  }

  get template() {
    return `${SYSTEM_PATH}/templates/actors/ffg-${actorSheetType(this.actor.type)}-sheet.html`;
  }

  _configureRenderParts(options) {
    const parts = super._configureRenderParts(options);
    parts.sheet.template = this.template;
    return parts;
  }

  async _prepareContext(options={}) {
    if(this.actor.type==='vehicle'&&this.actor.flags?.[SYSTEM_ID]?.npcVehicle?.version===1&&!this.actor.pack){
      const {consolidateNpcPassengers}=await import('../helpers/npc-vehicle.mjs');
      await consolidateNpcPassengers(this.actor,{render:false});
    }
    const context = await prepareLegacySheetContext(this, options, ActorSheetFFG.prototype.getData);
    if (this.actor.type === "character") context.canEditIdentity = canEditIdentity(this);
    if (this.actor.type === "character" && context.data?.characteristics) {
      context.startingScores = startingScoreFields(this);
    }
    if (this.actor.type === 'vehicle') {
      const editable = this.isEditable && this.actor.isOwner;
      context.vehicleHardpoints = vehicleHardpoints(this.actor);
      context.canUseVehicleWorkshop = editable && !this._manualEditMode && !this.actor.pack;
      const kits = this.actor.items.filter(item => item.type === 'shipattachment');
      context.vehicleKitMods = Object.fromEntries(kits.map(item => [item.id, Boolean(modificationOptions(item).length)]));
      context.vehicleKitState = Object.fromEntries(kits.map(item => [item.id, workshopState(item)]));
      context.vehicleConsumables = vehicleConsumables(this.actor);
      context.vehicleFuel = vehicleFuel(this.actor);
      context.vehicleMinionGroup = vehicleMinionGroup(this.actor);
      context.vehicleMaintenance = vehicleMaintenance(this.actor);
      context.maintenanceInputId = this.id + '-maintenance';
      context.canEditConsumableStock = editable && game.user.isGM;
      context.canEditVehicle = editable;
      context.hideVehicleFactions = !game.user.isGM;
      [context.vehicleOwners, context.vehicleMalfunctionsHtml, context.vehicleLogbookHtml] = await Promise.all([
        prepareVehicleOwners(this.actor),
        this._sheetTab === 'damage' ? renderVehicleMalfunctions(this) : '',
        this._sheetTab === 'logbook' ? renderVehicleLogbook(this) : ''
      ]);
    }
    if (this.actor.type === 'vehicle' || actorSheetType(this.actor.type) === 'homestead') {
      context.hideInteriorPlan = !supportsVehiclePlan(this.actor) || this.actor.pack || this.actor.isToken;
      context.baseGallery = baseGalleryContext(this);
      context.hideBaseGallery = !context.baseGallery;
      context.basePlan = basePlanContext(this.actor);
      context.hideBasePlan = !context.basePlan;
    }
    context.inventoryPossessionsEnabled=['character','minion','rival','nemesis'].includes(this.actor.type);
    if (context.inventoryPossessionsEnabled) {
      const carried = [];
      context.possessions = [];
      for (const item of context.items?.contents ?? context.items ?? []) {
        if (isPossession(item)) {
          const source = item._source ?? item;
          context.possessions.push({
            _id: source._id ?? item.id, name: source.name, img: source.img,
            system: {quantity: source.system.quantity},
            possessionTypeLabel: game.i18n.localize(`TYPES.Item.${item.type}`),
          });
        } else carried.push(item);
      }
      context.items = carried;
    }
    return context;
  }

  _preSyncPartState(partId, newElement, priorElement, state) {
    super._preSyncPartState(partId, newElement, priorElement, state);
    if (partId !== 'sheet') return;
    state.ffgActiveTab = this._sheetTab;
    // Foundry's generic ".tab" selector only saves the first tab. The root
    // window-content and the equipment tab can both be scrolled independently.
    const selectors = ['', '.sheet-body', '.sheet-tabs', '.header-description-block', '.ffg-combat-layout',
      ...Array.from(priorElement.querySelectorAll('.tab[data-tab]'),
        tab => `.tab[data-tab="${CSS.escape(tab.dataset.tab)}"]`)];
    state.scrollPositions = selectors.flatMap(selector => {
      const element = selector ? priorElement.querySelector(selector) : priorElement;
      return element ? [[selector, element.scrollTop, element.scrollLeft]] : [];
    });
  }

  _syncPartState(partId, newElement, priorElement, state) {
    // Restore visibility synchronously, before restoring scroll offsets. Hidden
    // tabs clamp scrollTop to zero; legacy listeners are attached later.
    if (partId === 'sheet' && state.ffgActiveTab) {
      for (const tab of newElement.querySelectorAll('.tab[data-tab], .sheet-tabs [data-tab]')) {
        tab.classList.toggle('active', tab.dataset.tab === state.ffgActiveTab);
      }
    }
    super._syncPartState(partId, newElement, priorElement, state);
  }

  async _renderHTML(context, options) {
    const result = await super._renderHTML(context, options);
    const element = result.sheet;
    if (element) {
      // Finish the sidebar while the new template is still detached. Adding
      // these controls after awaited render hooks visibly shrinks and regrows it.
      this._prepareSidebar(element);
      const active = this._sheetTab ?? element.querySelector('.sheet-tabs [data-tab]')?.dataset.tab;
      for (const tab of element.querySelectorAll('.tab[data-tab], .sheet-tabs [data-tab]')) {
        tab.classList.toggle('active', tab.dataset.tab === active);
      }
    }
    if(element){
      // Build the final credits layout before insertion and scroll restoration.
      renderCharacterCredits(this,element);
      prepareCombatSheet(this,element,context);
      if (!context.ffgCompendiumPreview) renderActorCampField(this,element);
      prepareGroundMovement(this,element);
      await this._prepareInventoryControls(element, context);
      renderReviewedTalentControls(this,element);
      // Insert complete skill rows so updates never expose empty dice previews.
      await Promise.all([...element.querySelectorAll('.skill')].map(async row=>{
        try{
          await DiceHelpers.addSkillDicePool(context,row);
          row.dataset.ffgSkillPreview='ready';
        }catch(error){CONFIG.logger.error(error);}
      }));
    }
    return result;
  }

  async _prepareInventoryControls(element, context) {
    // Combat mode moves equipment into the visible combat layout.
    const inventory = context.inventoryPossessionsEnabled && !this._ffgCombatMode
      ? element.querySelector('.tab[data-tab="items"]') : null;
    const prepare = async () => {
      await activateInventoryImagePreview(this, inventory ?? element);
      activateInventoryPossessions(this, inventory ?? element);
    };
    if (!inventory || inventory.classList.contains('active')) return prepare();

    // Foundry changes the tab class for both clicks and programmatic selection.
    const observer = new MutationObserver(async () => {
      if (!inventory.classList.contains('active')) return;
      observer.disconnect();
      try {
        await prepare();
      } catch (error) {
        CONFIG.logger.error(error);
        observer.observe(inventory, {attributes: true, attributeFilter: ['class']});
      }
    });
    observer.observe(inventory, {attributes: true, attributeFilter: ['class']});
  }

  _prepareSidebar(element) {
    const isCharacter = this.actor.type === 'character';
    const npcWithTalents = ['minion', 'rival', 'nemesis'].includes(this.actor.type) && hasSummaryTalents(this.actor);
    {
      const sidebar = element.querySelector('.sheet-tabs');
      if (sidebar) {
        prepareVehiclePlanButton(this, sidebar);
        sidebar.querySelectorAll('.ffg-summary-button').forEach(button => button.remove());
        if (this.actor.pack) return;
        const summaryButtons = [];
        if (isCharacter || npcWithTalents) summaryButtons.push([game.i18n.localize("SWFFG.UI.Actor.TalentSummary"), 'fa-list-check', showTalentSummary]);
        if (isCharacter || npcWithTalents) summaryButtons.push([game.i18n.localize("SWFFG.UI.Actor.TriggerTalent"), 'fa-bolt', async sheet => {try {await (await import('../helpers/triggered-talents.js')).showTriggeredTalents(sheet);} catch(error) {ui.notifications.error(error.message);}}]);
        for (const [label, icon, show] of summaryButtons) {
          const button = document.createElement('button');
          button.type = 'button';
          button.className = 'ffg-summary-button';
          button.title = label;
          button.setAttribute('aria-label', label);
          const symbol = document.createElement('i');
          symbol.className = `fa-solid ${icon}`;
          symbol.setAttribute('aria-hidden', 'true');
          button.append(symbol);
          button.addEventListener('click', event => {
            event.preventDefault();
            event.stopPropagation();
            void show(this);
          });
          sidebar.append(button);
        }
      }
    }
  }

  async _renderFrame(options) {
    const frame=await super._renderFrame(options);
    frame.classList.add('ffg-sheet-pending');
    frame.classList.toggle('ffg-compendium-preview', isCompendiumDocument(this.actor));
    frame.classList.add(this.actor.type,actorSheetType(this.actor.type),this.isEditable?'editable':'locked');frame.querySelector('.window-content')?.classList.add(this.actor.type,actorSheetType(this.actor.type));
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
    activateVehicleDefenseImage(this);
    activateHomesteadFields(this);


    activateAutoCrew(this);
    activateVehicleMinionGroup(this);
    activateVehicleOwners(this);
    activateVehicleLogbook(this);
    if (this.actor.type === 'vehicle') {
      renderPanelWhenActive(this.element.querySelector('.ffg-vehicle-malfunctions'), () => renderVehicleMalfunctions(this));
    }

    const {renderDodgeButton}=await import('../helpers/dodge-reaction.js');
    renderDodgeButton(this);
    annotateTalentMechanisms(this);

    const actorClasses = ["character", "nemesis", "rival", "minion", "vehicle", "homestead", "groupinventory", "editable", "locked"];
    this.element.classList.remove(...actorClasses);
    this.element.classList.add(this.actor.type, actorSheetType(this.actor.type), this.isEditable ? "editable" : "locked");
    // Legacy styles expect the actor type on the content inside the sheet host.
    const content = this.element.querySelector(".window-content");
    content.classList.remove(...actorClasses);
    content.classList.add(this.actor.type,actorSheetType(this.actor.type));
    const isCharacter = this.actor.type === 'character';
    const npcWithTalents = ['minion', 'rival', 'nemesis'].includes(this.actor.type) && hasSummaryTalents(this.actor);
    if (isCharacter || npcWithTalents) void showTalentSummary(this, true);
    else if (this._talentSummary?.rendered) void this._talentSummary.close();
    if (isCharacter) {
      void showEquipmentSummary(this, true);
      this._identityObserver?.disconnect();
      this._identityObserver = observeIdentityLists(this);
      for (const input of this.element.querySelectorAll("select[data-starting-score]")) {
        input.addEventListener("change", async event => {
          event.stopPropagation();
          const update = startingScoreUpdate(this, input.dataset.startingScore, Number(input.value), input.dataset.speciesId);
          if (!update || !await this.actor.update(update)) await this.render(false);
        });
      }
      if (this.actor.flags?.[SYSTEM_ID]?.automaticStats?.enabled) {
        for (const path of ["wounds.max", "strain.max", "soak.value", "defence.melee", "defence.ranged", "encumbrance.max"]) {
          const input = this.element.querySelector(`[name="data.stats.${path}"], [name="system.stats.${path}"]`);
          if (input) {input.disabled = true; input.title = game.i18n.localize("SWFFG.UI.Actor.AutomaticCalculationHint");}
        }
      }
    }
    this._activateLegacyListeners($(this.element), context);
    this._syncEditModeButton();
    if(this.element?.ownerDocument){
      const {renderSkillModifierSummary}=await import('../helpers/skill-modifier-summary.js');
      renderSkillModifierSummary(this);
    }
    captureCombatRefresh(this);

  }

  _activateLegacyListeners(html, context) {
    return ActorSheetFFG.prototype._activateFFGListeners.call(this, html, context);
  }

  _syncEditModeButton() {
    const header = this.element.querySelector('.window-header');
    const title = header?.querySelector('.window-title');
    if (!title) return;

    this.element.querySelector('.ffg-edit-mode-notice')?.remove();
    if (this._manualEditMode && ['character', 'nemesis', 'rival', 'minion'].includes(this.actor.type)) {
      const notice = header.ownerDocument.createElement('p');
      notice.className = 'ffg-edit-mode-notice';
      notice.setAttribute('role', 'status');
      notice.textContent = game.i18n.localize('SWFFG.EditModeNotice');
      header.after(notice);
    }
    let button = header.querySelector('.ffg-edit-mode-toggle');
    const canToggle = () => (game.user.isGM || ["character", "homestead"].includes(this.actor.type))
      && this.isEditable && this.actor.isOwner && this.sheetoptions?.options.enableEditMode;
    if (!canToggle()) {
      button?.remove();
      return;
    }

    if (!button) {
      button = header.ownerDocument.createElement('button');
      button.type = 'button';
      button.dataset.action = 'ffgToggleEditMode';
      button.addEventListener('click', async event => {
        event.stopPropagation();
        if (!canToggle() || button.disabled) return;
        button.disabled = true;
        try {
          await this.sheetoptions.toggleEditMode();
        } finally {
          button.disabled = false;
        }
      });
      title.after(button);
    }

    const active = Boolean(this._manualEditMode);
    const label = game.i18n.localize(active ? 'SWFFG.DisableEditMode' : 'SWFFG.EnableEditMode');
    const icon = active ? 'fa-lock-open' : 'fa-lock';
    button.className = 'header-control ffg-edit-mode-toggle';
    const symbol = header.ownerDocument.createElement('i');
    symbol.className = `fa-solid ${icon}`;
    symbol.setAttribute('aria-hidden', 'true');
    button.replaceChildren(symbol);
    button.title = label;
    button.setAttribute('aria-label', label);
    button.setAttribute('aria-pressed', String(active));
  }

  render(force={}, options={}) {
    const settings=typeof force==='boolean'?{...options,force}:force??{};
    const partial=refreshCombatStats(this,settings,DiceHelpers);
    if(partial)return partial.catch(error=>{CONFIG.logger.error(error);this._ffgCombatRefresh=null;return super.render(settings);});
    this._ffgCombatRefresh=null;
    return super.render(settings);
  }

  async _onSubmit(event) {
    if (this.form?.reportValidity() === false) return;
    event?.preventDefault();
    const formData = new foundry.applications.ux.FormDataExtended(this.form);
    return this.constructor._onSubmitForm.call(this, event, this.form, formData);
  }

  static async _onSubmitForm(event, _form, formData) {
    if (!this.isEditable) return;
    const updateData = { ...formData.object };
    // User-reviewed career and armour bonuses are derived, including in manual edit mode.
    for(const key of this.actor._reviewedTalentPaths??[]){delete updateData[key];delete updateData[key.replace(/^system\./,'data.')];}

    const overrides = this._manualEditMode && !this.actor.flags?.[SYSTEM_ID]?.automaticStats?.enabled ? {} : foundry.utils.flattenObject(this.actor.overrides);
    for (const key of Object.keys(overrides)) {
      delete updateData[key];
      // These legacy templates still submit data.*, while V14 overrides use system.*.
      delete updateData[key.replace(/^system\./, "data.")];
    }
    // Blank/invalid numeric inputs must not erase persisted statistics on unrelated edits.
    for (const input of this.form?.querySelectorAll('[data-dtype="Number"], input[type="number"]') ?? []) {
      const value = updateData[input.name];
      if (input.disabled || value === null || value === "" || (value !== undefined && !Number.isFinite(Number(value)))) delete updateData[input.name];
    }
    if (this.actor.type === 'vehicle') {
      const changedName = event?.target?.name;
      const virtualEdit = {
        vehicleMaintenanceAmount: ['vehicleMaintenanceRevision', applyVehicleMaintenanceEdit],
        vehicleConsumablesAmount: ['vehicleConsumablesRevision', applyConsumableStockEdit],
        vehicleFuelCurrent: ['vehicleFuelRevision', applyVehicleFuelEdit]
      };
      const options = {changedName, isGM: game.user.isGM};
      try {
        if (Object.hasOwn(virtualEdit, changedName)) {
          const [revision, apply] = virtualEdit[changedName];
          const update = {[changedName]: updateData[changedName], [revision]: updateData[revision]};
          apply(this.actor, update, options);
          return await this.actor.update(update);
        }
        for (const [name, [revision]] of Object.entries(virtualEdit)) {
          delete updateData[name];
          delete updateData[revision];
        }
        // Fuel capacity is a regular actor flag, validated against the current reserve.
        if (Object.hasOwn(updateData, `flags.${SYSTEM_ID}.fuelCapacity`)) applyVehicleFuelEdit(this.actor, updateData, options);
      } catch (error) {
        ui.notifications.warn(error.message);
        this.render();
        return;
      }
    }
    return this._updateObject(event, updateData);
  }
}

const v2Lifecycle = new Set(["constructor", "activateListeners", "getData", "render", "_onSubmit"]);
for (const name of Object.getOwnPropertyNames(ActorSheetFFG.prototype)) {
  if (v2Lifecycle.has(name) || Object.hasOwn(ActorSheetFFGV2.prototype, name)) continue;
  Object.defineProperty(ActorSheetFFGV2.prototype, name, Object.getOwnPropertyDescriptor(ActorSheetFFG.prototype, name));
}
