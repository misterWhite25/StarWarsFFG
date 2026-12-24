import { SYSTEM_ID, SYSTEM_PATH } from "../system-id.mjs";
import {superiorKitBonus} from '../helpers/superior-kit.mjs';
import {prepareVehicleCreation,chooseVehicleMode} from '../helpers/npc-vehicle-ui.mjs';
import {npcVehicle} from '../helpers/npc-vehicle.mjs';
import {prepareIntegratedCrewCopy} from '../helpers/integrated-crew-model.mjs';
import {vehicleMinionGroup,convertVehicleMinionStress} from '../helpers/vehicle-minion-group.mjs';
import {vehicleFuel,CONSUMABLE_SCOPE} from '../helpers/vehicle-consumables.js';
import {isHomesteadType, GROUP_INVENTORY_ICON} from '../helpers/actor-types.mjs';
import {vehicleMalfunctionEffects,clampMalfunctionStats} from '../helpers/vehicle-malfunction-engine.js';
import {applyReviewedActorData} from "../helpers/reviewed-talent-state.js";
import { reviewedPassiveEffects, withoutReviewedChanges } from "../helpers/reviewed-passives.js";
import CharacteristicIncrease from "../helpers/characteristic-increase.js";
import AutomaticStats from "../helpers/automatic-stats.js";
import {workshopEffectAvailable} from '../helpers/kit-workshop.js';
import { getPreparedActiveEffectChanges } from "../compatibility/active-effects.js";
import ModifierHelpers from "../helpers/modifiers.js";

// Keep the first row for each exact name. Unranked and individually configured
// acquisitions may still produce several displayed rows with that name.
function appendTalentRow(rows, firstByName, item) {
  rows.push(item);
  if (!firstByName.has(item.name)) firstByName.set(item.name, item);
}

function activationOrder(activation) {
  if (typeof activation === "string") {
    if (activation.includes("Active")) {
      if (activation.includes("Out")) return 0;
      if (activation.includes("Maneuver")) return 1;
      if (activation.includes("Incidental")) return 2;
      return 3;
    }
    if (activation.includes("Passive")) return 4;
  }
  return 5;
}

function sortTalentRows(rows, compareActivation) {
  const key = CONFIG.FFG.theme === "starwars" ? "name" : "tier";
  return rows.sort((a, b) => {
    if (compareActivation) {
      const order = compareActivation(a, b);
      if (order) return order;
    }
    if (a[key] > b[key]) return 1;
    if (a[key] < b[key]) return -1;
    return 0;
  });
}

/**
 * Extend the base Actor entity.
 * @extends {Actor}
 */
export class ActorFFG extends Actor {

  static getDefaultArtwork(actorData){
    const artwork=super.getDefaultArtwork(actorData);
    if(!isHomesteadType(actorData.type))return artwork;
    const image=actorData.type==='groupinventory'?GROUP_INVENTORY_ICON:'icons/svg/city.svg';
    return {...artwork,img:image,texture:{...artwork.texture,src:image}};
  }


  // returns true if EditMode is not enabled, false otherwise. sends warning notification if EditMode is enabled and sendWarn is true
  verifyEditModeIsNotEnabled(sendWarn = true){
    const result = !this.getFlag(SYSTEM_ID, "config.enableEditMode");
    if(sendWarn && !result) {
      ui.notifications.warn(game.i18n.localize("SWFFG.UI.Actor.EditModeBlocked"));
    }
      return result;
  }

  static async createDialog(data={},createOptions={},dialogOptions={},renderOptions={}){
    if (createOptions.pack || createOptions.parent) {
      return super.createDialog(data, createOptions, dialogOptions, renderOptions);
    }
    const worldOptions = {...createOptions, ffgVehicleCreationUI:true};
    if (data.type === 'vehicle') {
      const choice = await chooseVehicleMode(data.name);
      if (!choice) return null;
      worldOptions.ffgVehicleChoice = choice;
    }
    return super.createDialog(data, worldOptions, dialogOptions, renderOptions);
  }

  static async create(data, options) {
    const createData = data;

    // Only apply defaults for newly created actors
    if (!(typeof data.system === "undefined")) {
      return super.create(createData, options);
    }

    switch (createData.type) {
      case "minion":
        createData.prototypeToken = {
          actorLink: false,
          disposition: CONST.TOKEN_DISPOSITIONS.HOSTILE,
          bar1: {
            attribute: "stats.wounds",
          },
        };
        break;
      case "character":
        createData.prototypeToken = {
          actorLink: true,
          disposition: CONST.TOKEN_DISPOSITIONS.FRIENDLY,
          bar1: {
            attribute: "stats.wounds",
          },
          bar2: {
            attribute: "stats.strain",
          },
        };
        break;
      case "rival":
        createData.prototypeToken = {
          actorLink: false,
          disposition: CONST.TOKEN_DISPOSITIONS.HOSTILE,
          bar1: {
            attribute: "stats.wounds",
          },
          bar2: {
            attribute: "stats.strain",
          },
        };
        break;
      case "nemesis":
        createData.prototypeToken = {
          actorLink: true,
          disposition: CONST.TOKEN_DISPOSITIONS.HOSTILE,
          bar1: {
            attribute: "stats.wounds",
          },
          bar2: {
            attribute: "stats.strain",
          },
        };
        break;
      case "vehicle":
        createData.prototypeToken = {
          actorLink: true,
          bar1: {
            attribute: "stats.hullTrauma",
          },
          bar2: {
            attribute: "stats.systemStrain",
          },
        };
        break;
    }
    return super.create(createData, options);
  }

  /** @override **/
  async _preCreate(data, operation, user) {
    if(!await prepareVehicleCreation(this,operation,user))return false;
    if(this.type==='vehicle'&&!this.pack&&!this.parent&&!npcVehicle(this))this.updateSource(prepareIntegratedCrewCopy(this.toObject(),this.id));
    // New world vehicles start full. Editing an existing ship or creating a token never refuels it.
    if(this.type==='vehicle'&&!this.pack&&!this.parent){
      const {max}=vehicleFuel(this);
      if(Number.isFinite(max)&&max>=0)this.updateSource({['flags.'+CONSUMABLE_SCOPE+'.voyageResources.resources.fuel']:max});
    }
    const defaultImages = {
      character: `${SYSTEM_PATH}/images/defaults/actors/character.png`,
      minion: `${SYSTEM_PATH}/images/defaults/actors/minion.png`,
      nemesis: `${SYSTEM_PATH}/images/defaults/actors/nemesis.png`,
      rival: `${SYSTEM_PATH}/images/defaults/actors/rival.png`,
      vehicle: `${SYSTEM_PATH}/images/defaults/actors/vehicle.png`,
      homestead: "icons/svg/city.svg",
      groupinventory: GROUP_INVENTORY_ICON,
    }
    if (game.user.id === user.id && (!data?.img || data?.img === "icons/svg/mystery-man.svg")) {
      if (Object.keys(defaultImages).includes(data.type)) {
        this.updateSource({img: defaultImages[data.type]});
      } else {
        // fall back to the previous default
        this.updateSource({img: "icons/svg/mystery-man.svg"});
      }
    }
    return {data, operation, user};
  }


  /** @override
   * We use this to update wounds, strain, and soak when characteristics are changed
   * It's implemented here since Edit Mode must be enabled to make a change here, which means
   *  any modifications from Active Effects are suspended and we can do simple math
   * It's somewhat assumed that direct characteristic modifications are being done during character creation
   * Anything else should be coming from Active Effects (e.g., on a talent giving +1 Brawn)
   */
  async _preUpdate(changes, options, user) {
    /**
     * Derived attributes:
     *  Wound Threshold - Species WT + Brawn. Further increases to Brawn DO NOT increase the WT.
     *  Strain Threshold - Species ST + Willpower. Further increases to Willpower DO NOT increase the ST.
     *  Soak - Brawn. Further increases to Brawn DO increase Soak.
     *  // this might be able to be done when you submit an update to the species item - we update the values of the existing AEs
     */

    // Reject invalid numeric stat writes at the document boundary as well as in the sheet.
    for (const [key, value] of Object.entries(changes)) {
      if (key.startsWith("system.stats.") && (value === null || typeof value === "number" && !Number.isFinite(value))) delete changes[key];
    }
    const pruneInvalid = object => {
      for (const [key, value] of Object.entries(object ?? {})) {
        if (value === null || typeof value === "number" && !Number.isFinite(value)) delete object[key];
        else if (value && typeof value === "object") pruneInvalid(value);
      }
    };
    pruneInvalid(changes.system?.stats);
    convertVehicleMinionStress(this, changes);
    
    if (["character", "rival", "nemesis"].includes(this.type) && !this.flags?.[SYSTEM_ID]?.automaticStats?.enabled) {
      const originalBrawn = this._source.system.characteristics?.Brawn?.value ?? 0;
      const updatedBrawn = changes?.system?.characteristics?.Brawn?.value;
      if (originalBrawn != null && updatedBrawn != null && Number.isFinite(Number(updatedBrawn)) && originalBrawn !== updatedBrawn) {
        
        // get the wounds without brawn modifying it, then add the new brawn value in
        const originalWounds = Number(this._source.system.stats?.wounds?.max ?? 0);
        const originalWoundsWithoutBrawn = originalWounds - originalBrawn;
        const updatedWounds = originalWoundsWithoutBrawn + parseInt(updatedBrawn);
        if (!Object.keys(changes.system).includes("stats")) {
          changes.system.stats = {};
        }
        if (changes.system.characteristics?.Brawn?.value) {
          changes.system.stats.Brawn = changes.system.characteristics.Brawn;
        }
        
        changes.system.stats = foundry.utils.mergeObject(
          changes.system.stats,
          {
            wounds: {
              max: updatedWounds,
            }
          }
        );
        // repeat the above process, but for soak
        const originalSoak = Number(this._source.system.stats?.soak?.value ?? 0);
        const originalSoakWithoutBrawn = originalSoak - originalBrawn;
        const updatedSoak = originalSoakWithoutBrawn + Number(updatedBrawn);
        
        changes.system.stats = foundry.utils.mergeObject(
          changes.system.stats,
          {
            soak: {
              value: updatedSoak,
            }
          }
        );
        // repeat the above process, but for encumbrance threshold
        const originalEncumbrance = Number(this._source.system.stats?.encumbrance?.max ?? 5);
        const originalEncumbranceWithoutBrawn = originalEncumbrance - originalBrawn;
        const updatedEncumbrance = originalEncumbranceWithoutBrawn + parseInt(updatedBrawn);
        
        changes.system.stats = foundry.utils.mergeObject(
          changes.system.stats,
          {
            encumbrance: {
              max: updatedEncumbrance,
            }
          }
        );
      }
      const originalWillpower = this._source.system.characteristics?.Willpower?.value ?? 0;
      const updatedWillpower = changes.system?.characteristics?.Willpower?.value;
      if (originalWillpower != null && updatedWillpower != null && Number.isFinite(Number(updatedWillpower)) && originalWillpower !== updatedWillpower) {
        
        if (!Object.keys(changes.system).includes("stats")) {
          changes.system.stats = {};
        }
        if (changes.system.characteristics?.Willpower?.value) {
          changes.system.stats.Willpower = changes.system.characteristics.Willpower;
        }
        if (this._source.system.stats?.strain) {
          // get the soak without willpower modifying it, then add the new willpower value in
          const originalStrain = Number(this._source.system.stats.strain.max ?? 0);
          const originalStrainWithoutWillpower = originalStrain - originalWillpower;
          const updatedStrain = originalStrainWithoutWillpower + Number(updatedWillpower);
          
          changes.system.stats = foundry.utils.mergeObject(
            changes.system.stats,
            {
              strain: {
                max: updatedStrain,
              }
            }
          );
        }
      }
    }
    await super._preUpdate(changes, options, user);
  }

  /**
   * Augment the basic actor data with additional dynamic data.
   */
  prepareDerivedData() {
    const actor = this;
    const data = actor.system;

    // if the actor has skills, add custom skills
    if (data.skills) {
      let skills = JSON.parse(JSON.stringify(CONFIG.FFG.skills));

      data.skills = foundry.utils.mergeObject(skills, data.skills);

      // Filter out skills that are not custom (manually added) or part of the current system skill list
      Object.keys(data.skills)
      .filter(s => !data.skills[s].custom && !CONFIG.FFG.skills[s])
      .forEach(s => delete data.skills[s]);

      let unique = [...new Set(Object.values(data.skills).map((item) => item.type))];
      if (unique.indexOf("General") > 0) {
        const generalIndex = unique.indexOf("General");
        unique[generalIndex] = unique[0];
        unique[0] = "General";
      }
      data.skilltypes = unique.map((item) => {
        return { type: item, label: game.i18n.localize(`SWFFG.Skills${item}`) === `SWFFG.Skills${item}` ? item : game.i18n.localize(`SWFFG.Skills${item}`) };
      });
    }

    // add values for above threshold
    if (["character", "nemesis"].includes(actor.type)) {
      data.stats.woundsOverThreshold = data.stats.wounds.value - data.stats.wounds.max;
      data.stats.strainOverThreshold = data.stats.strain.value - data.stats.strain.max;
    } else if (["rival", "minion"].includes(actor.type)) {
      data.stats.woundsOverThreshold = data.stats.wounds.value - data.stats.wounds.max;
    } else if (["vehicle"].includes(actor.type)) {
      data.stats.hullOverThreshold = data.stats.hullTrauma.value - vehicleMinionGroup(actor).totalHull;
      data.stats.systemStrainOverThreshold = vehicleMinionGroup(actor).enabled ? 0 : data.stats.systemStrain.value - data.stats.systemStrain.max;
    }

    this._prepareSharedData(actor);
    if (actor.type === "minion") this._prepareMinionData(actor);
    if (["character", "nemesis", "rival"].includes(actor.type)) {
      this._prepareCharacterData(actor);
      this._prepareSources(actor);
    }

    if (this.type === "character" && this.flags?.[SYSTEM_ID]?.automaticStats?.enabled) {
      AutomaticStats.apply(this);
    }

    clampMalfunctionStats(this);
    applyReviewedActorData(this);

    // Embedded weapons prepare before initial actor effects in V14. Rebuild
    // their derived damage from source after species/implant characteristics apply.
    for (const item of this.items) {
      if (item.type === "weapon" && item.system.characteristic?.value) item.prepareData();
    }
  }

  _prepareSharedData(actorData) {
    const data = actorData.system;
    //data.biography = PopoutEditor.replaceRollTags(data.biography, actorData);

    // localize characteristic names
    if (actorData.type !== "vehicle" && !isHomesteadType(actorData.type)) {
      for (let characteristic of Object.keys(data.characteristics)) {
        const strId = `SWFFG.Characteristic${this._capitalize(characteristic)}`;
        const localizedField = game.i18n.localize(strId);

        data.characteristics[characteristic].label = localizedField;
      }

      //localize skill names
      for (let skill of Object.keys(data.skills)) {
        let skillLabel = CONFIG.FFG.skills?.[skill]?.label;

        if (!skillLabel) {
          // this is a one-off skill added directly to the character
          skillLabel = data.skills[skill].label;
        }

        const localizedField = game.i18n.localize(skillLabel);

        data.skills[skill].label = localizedField;
      }
    }

    // Create list of active effects changing this actor
    data.effects = actorData.effects.contents;
    actorData.items.forEach(item => {
      data.effects.push(...item.effects.contents);
    });

    if (["character", "nemesis", "rival", "minion"].includes(actorData.type)) {
      const automatic = actorData.type === "character" && actorData.flags?.[SYSTEM_ID]?.automaticStats?.enabled;
      if (automatic || game.settings.get(SYSTEM_ID, "enableSoakCalc")) this._calculateDerivedValues(actorData);
    } else if (["vehicle"].includes(actorData.type)) {
      this._calculateDerivedValues(actorData);
    }
  }

  /**
   * Prepare Minion type specific data
   */
  _prepareMinionData(actorData) {
    const data = actorData.system;

    // Set Wounds threshold to unit_wounds * quantity to account for minion group health.
    data.stats.wounds.max = Math.floor(data.unit_wounds.value * data.quantity.max);
    // Check we don't go below 0.
    if (data.stats.wounds.max < 0) {
      data.stats.wounds.max = 0;
    }

    //Calculate the number of alive minions
    data.quantity.value = data.unit_wounds.value > 0
      ? Math.max(Math.min(data.quantity.max, data.quantity.max - Math.floor((data.stats.wounds.value - 1) / data.unit_wounds.value)), 0)
      : Math.max(0, data.quantity.max);
    data.stats.woundsOverThreshold = data.stats.wounds.value - data.stats.wounds.max;

    // Loop through Skills, and where groupskill = true, set the rank to 1*(quantity-1).
    for (let [key, skill] of Object.entries(data.skills)) {
      // Check to see if this is a group skill, otherwise do nothing.
      if (skill.groupskill) {
        skill.rank = Math.floor(1 * (data.quantity.value - 1));
        // Check we don't go below 0.
        if (skill.rank < 0) {
          skill.rank = 0;
        } else if (skill.rank > 5) {
          skill.rank = 5;
        }
      } else if (!skill.groupskill) {
        skill.rank = data.skills[key].rank;
      }
    }

    const rows = [];
    const firstByName = new Map();
    for (const talent of actorData.items) {
      if (talent.type !== "talent") continue;
      const source = { type: "talent", typeLabel: "SWFFG.Talent", name: talent.name, id: talent.id };
      const ranked = talent.system.ranks?.ranked;
      const rank = ranked ? talent.system.ranks.current : "N/A";
      const existing = ranked && firstByName.get(talent.name);
      if (existing) {
        existing.source.push(source);
        existing.rank += rank;
        if (CONFIG.FFG.theme !== "starwars") {
          existing.tier = Math.abs(existing.rank + (parseInt(talent.system.tier, 10) - 1));
        }
        continue;
      }
      const row = {
        name: talent.name, itemId: talent.id, description: talent.system.description,
        activation: talent.system.activation?.value, activationLabel: talent.system.activation?.label,
        isRanked: ranked, rank, source: [source]
      };
      if (CONFIG.FFG.theme !== "starwars") row.tier = parseInt(talent.system.tier, 10);
      appendTalentRow(rows, firstByName, row);
    }
    actorData.talentList = sortTalentRows(rows);
  }

  /**
   * Prepare Character type specific data
   */
  _prepareCharacterData(actorData) {
    const data = actorData;

    const specializations = [];
    const talents = [];
    const linkedCharacteristicTalents = new Set();
    for (const item of actorData.items) {
      if (item.type === "specialization") specializations.push(item);
      if (item.type !== "talent") continue;
      talents.push(item);
      const link = item.flags?.[SYSTEM_ID]?.characteristicIncrease;
      if (link?.sourceSpecializationId && link.sourceTalentKey) {
        linkedCharacteristicTalents.add(`${link.sourceSpecializationId}.${link.sourceTalentKey}`);
      }
    }

    const rows = [];
    const firstByName = new Map();
    for (const specialization of specializations) {
      for (const [slot, talent] of Object.entries(specialization.system.talents)) {
        if (talent.islearned !== true || linkedCharacteristicTalents.has(`${specialization.id}.${slot}`)) continue;
        const source = { type: "specialization", typeLabel: "SWFFG.Specialization", name: specialization.name, id: specialization.id, slot };
        const rank = talent.isRanked ? talent.rank || 1 : "N/A";
        const existing = talent.isRanked && firstByName.get(talent.name);
        if (existing) {
          existing.source.push(source);
          existing.rank += rank;
          continue;
        }
        const row = JSON.parse(JSON.stringify(talent));
        row.firstSpecialization = specialization.id;
        row.source = [source];
        row.rank = rank;
        appendTalentRow(rows, firstByName, row);
      }
    }

    for (const talent of talents) {
      const separateAcquisition = CharacteristicIncrease.matches(talent);
      const species = talent.flags?.[SYSTEM_ID]?.fromSpecies;
      const source = { type: species ? "species" : "talent", typeLabel: species ? "SWFFG.Species" : "SWFFG.Talent", name: talent.name, id: talent.id };
      const ranked = talent.system?.ranks?.ranked;
      const rank = ranked ? talent.system.ranks.current : "N/A";
      const existing = ranked && !separateAcquisition && firstByName.get(talent.name);
      if (existing) {
        existing.isDirectlyAdded = true;
        existing.source.push(source);
        existing.rank += rank;
        if (CONFIG.FFG.theme !== "starwars") {
          existing.tier = Math.abs(parseInt(existing.rank) + (parseInt(talent.system?.tier, 10) - 1));
        }
        continue;
      }
      const row = {
        name: talent.name, itemId: talent.id, description: talent.system?.description,
        activation: talent.system?.activation?.value, activationLabel: talent.system?.activation?.label,
        isRanked: ranked, rank, source: [source], isDirectlyAdded: true, separateAcquisition,
        characteristicChoice: separateAcquisition ? CharacteristicIncrease.label(talent) : null
      };
      if (CONFIG.FFG.theme !== "starwars") row.tier = parseInt(talent.system?.tier, 10);
      appendTalentRow(rows, firstByName, row);
    }

    const sorting = actorData.flags?.config?.talentSorting;
    const group = sorting === "1" || ((!sorting || sorting === "0") && game.settings.get(SYSTEM_ID, "talentSorting"));
    data.talentList = sortTalentRows(rows, group ? this._sortTalents : undefined);

    if (data?.obligationlist && Object.keys(data.obligationlist).length > 0) {
      let obligation = 0;
      Object.keys(data.obligationlist).forEach((element) => {
        const item = data.obligationlist[element];

        if (parseInt(item.magnitude, 10)) {
          obligation += parseInt(item.magnitude, 10);
        }
      });
      data.obligations.value = obligation;
    }

    if (data?.dutylist && Object.keys(data.dutylist).length > 0) {
      let duty = 0;
      Object.keys(data.dutylist).forEach((element) => {
        const item = data.dutylist[element];
        if (parseInt(item.magnitude, 10)) {
          duty += parseInt(item.magnitude, 10);
        }
      });
      data.duty.value = duty;
    }
  }

  /**
   * Generate source data for dice pools - show where the dice come from
   * @param actorData - an instance of an actor
   * @private
   */
  _prepareSources(actorData) {
    const skills = actorData.system.skills;
    function addSources(effect, name, type) {
      if (effect.disabled) return;
      for (const change of getPreparedActiveEffectChanges(effect)) {
        if (!change.key?.startsWith("system.skills.")) continue;
        const [, , skillName, modifier] = change.key.split(".");
        if (!skillName || !modifier) continue;
        // Imported effects also use a lowercase first letter for standard skills.
        const key = Object.hasOwn(skills, skillName) ? skillName : skillName.charAt(0).toUpperCase() + skillName.slice(1);
        if (!Object.hasOwn(skills, key) || !skills[key]) continue;
        const sources = skills[key][modifier + "source"] ??= [];
        sources.push({modtype: ModifierHelpers.getModTypeByModPath(change.key),
          key: "purchased", name, value: change.value, type});
      }
    }

    for (const effect of actorData.getEmbeddedCollection("ActiveEffect")) {
      const purchased = effect.name.startsWith("purchased-");
      addSources(effect, purchased ? "User Action" : "Status Effect", purchased ? "XP Purchase" : effect.name);
    }
    for (const item of actorData.items) {
      if (item.flags?.[SYSTEM_ID]?.inventoryLocation === "possession") continue;
      for (const effect of item.getEmbeddedCollection("ActiveEffect")) {
        addSources(effect, item.type, item.name);
      }
    }
  }

  _calculateDerivedValues(actorData) {
    const data = actorData.system;
    const items = actorData.items;
    var encum = 0;

    // Loop through all items
    items.forEach(function(item) {
      if((item?.flags?.[SYSTEM_ID]?.inventoryLocation==='possession'))return;
      try {
        // Calculate encumbrance, only if encumbrance value exists
        if (item.system?.encumbrance?.adjusted !== undefined || item.system?.encumbrance?.value !== undefined) {
          const {value, adjusted} = item.system.encumbrance;
          // Ship attachments store a default adjusted zero without recalculating it.
          const weight = item.type === "shipattachment" ? value ?? adjusted : adjusted ?? value;
          const encumbrance = Math.max(0, Number(weight) || 0);
          const count = Math.max(0, Number(item.system.quantity?.value ?? 1) || 0);
          // Only one copy is worn; other copies remain carried at full encumbrance.
          const wornReduction = item.type === "armour" && item.system.equippable?.equipped && count > 0
            ? Math.min(3, encumbrance) : 0;
          encum += encumbrance * count - wornReduction;
        }
      } catch (err) {
        CONFIG.logger.error(`Error calculating derived Encumbrance`, err);
      }
    });

    // Set Encumbrance value on character.
    data.stats.encumbrance.value = encum;
  }

  /**
   * Capitalize string
   * @param  {String} s   String value to capitalize
   */
  _capitalize(s) {
    if (typeof s !== "string") return "";
    return s.charAt(0).toUpperCase() + s.slice(1);
  }

  _sortTalents(a, b) {
    return activationOrder(a.activation) - activationOrder(b.activation);
  }

  /** @override **/
  /*
    This function is identical to the overridden function except that it does not enforce a maximum value for the update
  */
  async modifyTokenAttribute(attribute, value, isDelta, isBar) {
    const attr = foundry.utils.getProperty(this.system, attribute);
    const current = isBar ? attr.value : attr;
    const update = isDelta ? current + value : value;
    if ( update === current ) return this;

    // Determine the updates to make to the actor data
    let updates;
    if (isBar && ["stats.wounds", "stats.strain", "stats.hullTrauma", "stats.systemStrain"].includes(attribute)) {
      updates = {[`system.${attribute}.value`]: Math.max(update, 0)};
    } else if (isBar) {
      updates = {[`system.${attribute}.value`]: Math.clamp(update, 0, attr.max)};
    } else {
      updates = {[`system.${attribute}`]: update};
    }

    // Allow a hook to override these changes
    const allowed = Hooks.call("modifyTokenAttribute", {attribute, value, isDelta, isBar}, updates);
    return allowed !== false ? this.update(updates) : this;
  }

  /** @override **/
  *allApplicableEffects() {
    for(const effect of super.allApplicableEffects()){
      if (effect.parent?.flags?.[SYSTEM_ID]?.inventoryLocation === 'possession' || !workshopEffectAvailable(effect)) continue;
      // Older XP purchases increased soak only. Keep the missing threshold bonus
      // on the effect so disabling or refunding it also removes the bonus.
      if (effect.parent === this && AutomaticStats.purchasedCharacteristic(effect) === 'Brawn' &&
          !effect._source.system.changes.some(change => change.key === 'system.stats.encumbrance.max')) {
        const data = effect.toObject();
        data.system.changes.push({key: 'system.stats.encumbrance.max', type: 'add', value: 1});
        yield new CONFIG.ActiveEffect.documentClass(data, {parent: this});
        continue;
      }
      // Ordinary sheets read base soak from the inherent effect. Automatic
      // statistics already use adjusted armour and ignore this effect.
      const armour = effect.parent;
      if (armour?.type === 'armour' && effect.name === '(inherent)' && armour.system.equippable?.equipped
          && Number(armour.system.quantity?.value ?? 1) > 0 && superiorKitBonus(armour)?.soak) {
        const data = effect.toObject();
        const soak = data.system.changes.find(change => change.key === 'system.stats.soak.value');
        if (soak && Number(soak.value) === Number(armour.system.soak.value)) {
          soak.value = Number(soak.value) + 1;
          yield new CONFIG.ActiveEffect.documentClass(data, {parent: armour});
          continue;
        }
      }
      const remaining=withoutReviewedChanges(effect);
      if(remaining){if(remaining.length){const data=effect.toObject();data.system.changes=remaining;yield new CONFIG.ActiveEffect.documentClass(data,{parent:effect.parent});}}
      else yield effect;
    }
    yield* reviewedPassiveEffects(this,CONFIG.ActiveEffect?.documentClass);
    yield* vehicleMalfunctionEffects(this,CONFIG.ActiveEffect?.documentClass);
  }

  applyActiveEffects(phase) {
    // v14 calls this again after derived data. Do not count initial bonuses twice.
    if (phase && phase !== "initial") {
      const result = super.applyActiveEffects(phase);
      if (phase === "final" && this.type === "character" && this.flags?.[SYSTEM_ID]?.automaticStats?.enabled) AutomaticStats.apply(this);
      return result;
    }
    // A Force bonus can appear after the skill that uses it. Keep those
    // prepared changes until the total is known without regenerating all effects.
    let maxForceRating = parseInt(this.system?.stats?.forcePool?.max);
    const forceSkills = [];
    for (const effect of this.allApplicableEffects()) {
      if (!effect.active) continue;
      for (const change of getPreparedActiveEffectChanges(effect)) {
        if (change.key === "system.stats.forcePool.max") {
          maxForceRating += parseInt(change.value);
        } else if (change.key?.includes("system.skills") && change.key.includes(".force")) {
          forceSkills.push(change);
        }
      }
    }
    const available = Math.max(maxForceRating - parseInt(this.system?.stats?.forcePool?.value), 0);
    for (const change of forceSkills) change.value = available;
    return super.applyActiveEffects(phase);
  }
}
