import { SYSTEM_PATH } from "../system-id.mjs";
import { ActorSheetFFG } from "./actor-sheet-ffg.js";

export class AdversarySheetFFG extends ActorSheetFFG {
  constructor(...args) {
    super(...args);
  }

  /** @override */
  get template() {
    const path = `${SYSTEM_PATH}/templates/actors`;
    return `${path}/ffg-adversary-sheet.html`;
  }

  /** @override */
  static get defaultOptions() {
    return foundry.utils.mergeObject(super.defaultOptions, {
      classes: ["starwarsffg", "sheet", "actor", "adversary"],
      template: `${SYSTEM_PATH}/templates/actors/ffg-adversary-sheet.html`,
      width: 710,
      height: 650,
      tabs: [{ navSelector: ".sheet-tabs", contentSelector: ".sheet-body", initial: "characteristics" }],
      scrollY: [".tableWithHeader", ".tab", ".skillsGrid", ".skillsTablesGrid"],
    });
  }

  async getData(options) {
    const data = await super.getData(options);
    if (this.actor.type === "character") {
      this.position.width = 595;
      this.position.height = data.limited ? 165 : 783;
    }
    data.items = Array.from(this.actor.items);
    return data;
  }

  /** @override */
  activateListeners(html) {
    super.activateListeners(html);
    return this._activateAdversaryListeners(html);
  }

  /** Bind the listeners specific to the adversary presentation. */
  _activateAdversaryListeners(_html) {
    if (!this.isEditable) return;

    if (this.actor.type === "character") {
      this.sheetoptions.clear();
      this.sheetoptions.register("enableAutoSoakCalculation", {
        name: game.i18n.localize("SWFFG.EnableSoakCalc"),
        hint: game.i18n.localize("SWFFG.EnableSoakCalcHint"),
        type: "Boolean",
        default: true,
      });
      this.sheetoptions.register("enableForcePool", {
        name: game.i18n.localize("SWFFG.EnableForcePool"),
        hint: game.i18n.localize("SWFFG.EnableForcePoolHint"),
        type: "Boolean",
        default: true,
      });
      this.sheetoptions.register("enableStrainThreshold", {
        name: game.i18n.localize("SWFFG.EnableStrainThreshold"),
        hint: game.i18n.localize("SWFFG.EnableStrainThresholdHint"),
        type: "Boolean",
        default: true,
      });
      this.sheetoptions.register("talentSorting", {
        name: game.i18n.localize("SWFFG.EnableSortTalentsByActivation"),
        type: "Array",
        default: 0,
        options: [game.i18n.localize("SWFFG.UseGlobalSetting"), game.i18n.localize("SWFFG.OptionValueYes"), game.i18n.localize("SWFFG.OptionValueNo")],
      });
    }
  }
}
