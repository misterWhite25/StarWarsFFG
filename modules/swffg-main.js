import { SYSTEM_ID, SYSTEM_PATH, SYSTEM_SOCKET } from "./system-id.mjs";
import {updateWizardPreview} from "./helpers/wizard-preview.mjs";
import "./helpers/trombinoscope.mjs";
import "./helpers/skill-hotbar.mjs";
import './helpers/roll-requests.mjs';
import {registerKitStockRequests} from './helpers/kit-workshop-stock.mjs';
Hooks.once('ready', registerKitStockRequests);
import {lazyApplication} from './helpers/lazy-application.mjs';
import {registerVehicleMinionTokens} from './helpers/vehicle-minion-tokens.mjs';
import {registerVehicleTokenArtwork} from './helpers/vehicle-token-artwork.mjs';
import './helpers/vehicle-factions.mjs';
import {isHomesteadType} from './helpers/actor-types.mjs';
import './helpers/player-character-dock.mjs';
import './helpers/character-sidebar.mjs';
import "./helpers/npc-command.mjs";
import "./space-combat/application.mjs";
import "./helpers/combat-turn-banner.mjs";
import "./helpers/ground-movement.mjs";
import {medicalItemType} from "./helpers/medical-item-type.mjs";
import "./helpers/market-participant.mjs";
import "./helpers/character-credit-balance.mjs";
import "./helpers/steelers-compendium-style.mjs";
import "./helpers/character-sheet-style.mjs";
import "./helpers/gm-toolbar.js";
import "./helpers/context-menu-groups.mjs";
import "./helpers/steelers-settings.mjs";
import "./helpers/shared-portraits.mjs";
import "./helpers/shared-journal.mjs";
import "./helpers/vehicle-deck.mjs";
import "./helpers/vehicle-deck-icons.mjs";
import "./helpers/vehicle-map-indicator.mjs";
import "./helpers/system-controls.mjs";
import "./helpers/sidebar-tab-layout.mjs";
import {registerAdversaryEquipmentArtwork, syncAdversaryEquipmentArtwork} from './helpers/adversary-equipment-art.mjs';
Hooks.once('init', registerAdversaryEquipmentArtwork);
import { registerVehicleDirectory } from "./helpers/vehicle-directory.js";
Hooks.once("init", registerVehicleDirectory);
import { annotateNpcDirectory } from "./helpers/npc-directory-labels.js";
import {registerSystemGuide,showSystemGuideAfterUpdate} from './helpers/system-guide.js';
Hooks.once('init',registerSystemGuide);
Hooks.once('ready',showSystemGuideAfterUpdate);
import { talentActivationKey } from './helpers/talent-activation.js';
import { renderCompendiumImagePreviews } from "./helpers/sheet-portrait.js";
Hooks.on("renderCompendium", renderCompendiumImagePreviews);
import { weaponQualityName } from "./helpers/weapon-selection.js";
import { registerGMDifficulty } from "./helpers/gm-difficulty.js";
import { registerPilotageSidebar } from "./helpers/pilotage-sidebar.mjs";
Hooks.once("init", registerGMDifficulty);
Hooks.once("init", registerPilotageSidebar);

import { tonioRulesEnabled, weaponSuccessDamage } from "./helpers/custom-rules.js";
import { renderCombatActions } from "./helpers/combat-actions.js";
import { registerCriticalTableRolls } from "./helpers/critical-table-roll.js";
const { DialogV2 } = foundry.applications.api;
import { deleteDataField } from "./compatibility/data-operators.js";
import { getActiveEffectChanges, activeEffectChangesUpdate } from "./compatibility/active-effects.js";
import EffectHelpers from "./helpers/effects.js";
/**
 * A systems implementation of the Star Wars RPG by Fantasy Flight Games.
 * Author: Esrin
 * Software License: GNU GPLv3
 */

// Import Modules
import { FFG } from "./swffg-config.js";
import { ActorFFG } from "./actors/actor-ffg.js";
import { TokenFFG } from "./tokens/token-ffg.js";
import CombatantFFG, {
  CombatFFG,
  CombatTrackerFFG,
  registerHandleCombatantRemoval,
  updateCombatTracker
} from "./combat-ffg.js";
import { ActiveEffectFFG} from "./active-effects/active-effect-ffg.js";
import { ItemFFG } from "./items/item-ffg.js";
import { ItemSheetFFGV2 } from "./items/item-sheet-ffg-v2.js";
import { ActorSheetFFGV2 } from "./actors/actor-sheet-ffg-v2.js";
import { AdversarySheetFFGV2 } from "./actors/adversary-sheet-ffg-v2.js";
import { AbilityDie, BoostDie, ChallengeDie, DicePoolFFG, DifficultyDie, ForceDie, ProficiencyDie, RollFFG, SetbackDie } from "./dice-pool-ffg.js";
import { GroupManager } from "./groupmanager-ffg.js";
import PopoutEditor from "./popout-editor.js";

import DiceHelpers from "./helpers/dice-helpers.js";
import Helpers from "./helpers/common.js";
import TemplateHelpers from "./helpers/partial-templates.js";
import DestinyTracker from "./ffg-destiny-tracker.js";
import { defaultSkillList } from "./config/ffg-skillslist.js";
import { skillModifierTypes } from "./config/ffg-modifiers.js";
import SettingsHelpers from "./settings/settings-helpers.js";
import {register_crew} from "./helpers/crew.js";

// Import Dice Types
import { createFFGMacro, updateMacro } from "./helpers/macros.js";
import CompendiumBrowser from "./compendium/compendium-browser.js";
Hooks.on('renderCompendium', CompendiumBrowser.addEquipmentGalleryControl);
import FlagMigrationHelpers from "./helpers/flag-migration-helpers.js";
import RollBuilderFFG from "./dice/roll-builder.js";
import {migrateCrewRoleDefinitions} from './helpers/crew-role-migration.mjs';
import {register_dice_enricher, register_oggdude_tag_enricher, register_roll_tag_enricher} from "./helpers/journal.js";
import { itemPillHover } from "./helpers/item-pill-hover.js";
import {drawAdversaryCount, drawMinionCount, registerTokenControls} from "./helpers/token.js";
import {handleUpdate} from "./swffg-migration.js";
import {CharacterCreator} from "./helpers/character-creator.js";
import {xpLogUndo} from "./helpers/actor-helpers.js";
import {register_system_tours} from "./helpers/tours.js";
import { actorDataModels, itemDataModels } from "./data-models/system-data-models.js";
import { registerTokenResourceLabels } from "./helpers/token-resource-labels.js";

/* -------------------------------------------- */
/*  Foundry VTT Initialization                  */
/* -------------------------------------------- */

async function parseSkillList() {
  try {
    return JSON.parse(await game.settings.get(SYSTEM_ID, "arraySkillList"));
  } catch {
    CONFIG.logger.log("Could not parse custom skill list, returning raw setting");
    return await game.settings.get(SYSTEM_ID, "arraySkillList");
  }
}

Hooks.on("setup", function (){
  // add dice symbol rendering to the text editor for journal pages
  register_roll_tag_enricher();
  register_oggdude_tag_enricher();
  register_dice_enricher();
  register_system_tours();
});

Hooks.once("init", async function () {
  registerCriticalTableRolls();
  console.log(`Initializing SWFFG System`);
  // Place our classes in their own namespace for later reference.
  game.ffg = {
    ActorFFG,
    TokenFFG,
    ItemFFG,
    CombatFFG,
    CombatantFFG,
    CombatTrackerFFG,
    RollFFG,
    DiceHelpers,
    RollBuilderFFG,
    addons: {
      PopoutEditor,
    },
    diceterms: [AbilityDie, BoostDie, ChallengeDie, DifficultyDie, ForceDie, ProficiencyDie, SetbackDie],
    ActiveEffectFFG,
  };

  // Define custom log prefix and logger
  CONFIG.module = "Starwars FFG";
  CONFIG.logger = Helpers.logger;

  // Define custom Entity classes. This will override the default Actor
  // to instead use our extended version.
  CONFIG.Actor.documentClass = ActorFFG;
  CONFIG.Item.documentClass = ItemFFG;
  registerTokenResourceLabels();
  Object.assign(CONFIG.Actor.dataModels, actorDataModels);
  Object.assign(CONFIG.Item.dataModels, itemDataModels);
  // ObjectField preserves imported data, but hides nested resources from V14's
  // schema inspection. Register paths from each model's plain initial data.
  CONFIG.Actor.trackableAttributes ??= {};
  for (const [type, Model] of Object.entries(actorDataModels)) {
    const attributes = foundry.documents.TokenDocument.getTrackedAttributes(new Model().toObject());
    CONFIG.Actor.trackableAttributes[type] = {
      bar: attributes.bar.map(path => path.join('.')),
      value: attributes.value.map(path => path.join('.')),
    };
  }
  CONFIG.ActiveEffect.documentClass = ActiveEffectFFG;

  // Keep FFG's once/combat expiry alongside the core V14 effect changes.
  CONFIG.ActiveEffect.dataModels.base = class extends foundry.data.ActiveEffectTypeDataModel {
    static defineSchema() {
      return {
        ...super.defineSchema(),
        duration: new foundry.data.fields.StringField({ required: false, nullable: true, initial: null }),
      };
    }
  };

  // Define custom Roll class
  CONFIG.Dice.rolls.push(CONFIG.Dice.rolls[0]);
  CONFIG.Dice.rolls[0] = RollFFG;

  // Define DiceTerms
  CONFIG.Dice.terms["a"] = AbilityDie;
  CONFIG.Dice.terms["b"] = BoostDie;
  CONFIG.Dice.terms["c"] = ChallengeDie;
  CONFIG.Dice.terms["i"] = DifficultyDie;
  CONFIG.Dice.terms["f"] = ForceDie;
  CONFIG.Dice.terms["p"] = ProficiencyDie;
  CONFIG.Dice.terms["s"] = SetbackDie;

  // Give global access to FFG config.
  CONFIG.FFG = FFG;

  // TURN ON OR OFF HOOK DEBUGGING
  CONFIG.debug.hooks = false;



  // register turn marker reconfigurator
  game.settings.register(SYSTEM_ID, "configuredTurnMarker", {
    name: "configuredTurnMarker",
    hint: "configuredTurnMarker",
    scope: "world",
    config: false,
    default: false,
    type: Boolean,
  });

  // Let Foundry draw bars; FFG tracks accumulated damage rather than remaining health.
  const drawTokenBar = foundry.canvas.placeables.Token.prototype._drawBar;
  foundry.canvas.placeables.Token.prototype._drawBar = function (number, bar, data) {
    const damage = ["stats.wounds", "stats.strain", "stats.hullTrauma", "stats.systemStrain"].includes(data.attribute);
    return drawTokenBar.call(this, number, bar, damage ? {...data, value: Math.max(0, Number(data.max) - Number(data.value))} : data);
  };

  // Load character templates so that dynamic skills lists work correctly
  await foundry.applications.handlebars.loadTemplates([`${SYSTEM_PATH}/templates/actors/ffg-character-sheet.html`, `${SYSTEM_PATH}/templates/actors/ffg-minion-sheet.html`]);

  SettingsHelpers.initLevelSettings();

  // Shared v14 sheet layout stays enabled when an alternate theme replaces the main CSS.

  const uitheme = game.settings.get(SYSTEM_ID, "ui-uitheme");

  switch (uitheme) {
    case "mandar": {
      $('link[href*="styles/starwarsffg.css"]').prop("disabled", true);
      $("head").append(`<link href="${SYSTEM_PATH}/styles/mandar.css" rel="stylesheet" type="text/css" media="all">`);
      break;
    }
    default: {
      $('link[href*="styles/starwarsffg.css"]').prop("disabled", false);
    }
  }

  $("head").append(`<link href="${SYSTEM_PATH}/styles/v14-sheets.css" rel="stylesheet" type="text/css" media="all">`);
  $("head").append(`<link href="${SYSTEM_PATH}/styles/space-chat.css" rel="stylesheet" type="text/css" media="all">`);
  $("head").append(`<link href="${SYSTEM_PATH}/styles/character-creator.css" rel="stylesheet" type="text/css" media="all">`);
  for (const style of ["theme-dark", "equipment-dark", "market-dark"]) {
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = new URL("../styles/" + style + ".css", import.meta.url).href;
    document.head.append(link);
  }

  /**
   * Register default XP spend notification
   */
  game.settings.register(SYSTEM_ID, "notifyOnXpSpend", {
    name: game.i18n.localize("SWFFG.Settings.Purchase.Notify.Name"),
    hint: game.i18n.localize("SWFFG.Settings.Purchase.Notify.Hint"),
    scope: "world",
    config: false,
    default: true,
    type: Boolean,
  });
  game.settings.register(SYSTEM_ID, "defaultObligation", {
    name: game.i18n.localize("SWFFG.Settings.Obligation.Default.Name"),
    hint: game.i18n.localize("SWFFG.Settings.Obligation.Default.Hint"),
    scope: "world",
    config: false,
    default: 20,
    type: Number,
  });
  game.settings.register(SYSTEM_ID, "defaultDuty", {
    name: game.i18n.localize("SWFFG.Settings.Duty.Default.Name"),
    hint: game.i18n.localize("SWFFG.Settings.Duty.Default.Hint"),
    scope: "world",
    config: false,
    default: 20,
    type: Number,
  });
  game.settings.register(SYSTEM_ID, "defaultMorality", {
    name: game.i18n.localize("SWFFG.Settings.Morality.Default.Name"),
    hint: game.i18n.localize("SWFFG.Settings.Morality.Default.Hint"),
    scope: "world",
    config: false,
    default: 50,
    type: Number,
  });
  game.settings.register(SYSTEM_ID, "maxRarity", {
    name: game.i18n.localize("SWFFG.Settings.CharCreator.Items.maxRarity.Name"),
    hint: game.i18n.localize("SWFFG.Settings.CharCreator.Items.maxRarity.Hint"),
    scope: "world",
    config: false,
    default: 6,
    type: Number,
  });
  game.settings.register(SYSTEM_ID, "allowRestricted", {
    name: game.i18n.localize("SWFFG.Settings.CharCreator.Items.allowRestricted.Name"),
    hint: game.i18n.localize("SWFFG.Settings.CharCreator.Items.allowRestricted.Hint"),
    scope: "world",
    config: false,
    default: false,
    type: Boolean,
  });
  game.settings.register(SYSTEM_ID, "defaultCredits", {
    name: game.i18n.localize("SWFFG.Settings.Credits.Default.Name"),
    hint: game.i18n.localize("SWFFG.Settings.Credits.Default.Hint"),
    scope: "world",
    config: false,
    default: 500,
    type: Number,
  });

  /**
   * Register the option to use generic slots for combat
   */
  game.settings.register(SYSTEM_ID, "useGenericSlots", {
    name: game.i18n.localize("SWFFG.Settings.UseGenericSlots.Name"),
    hint: game.i18n.localize("SWFFG.Settings.UseGenericSlots.Hint"),
    scope: "world",
    config: false,
    default: true,
    type: Boolean,
    onChange: (_rule) => window.location.reload()
  });

  registerVehicleTokenArtwork();

  if (game.settings.get(SYSTEM_ID, "useGenericSlots")) {
    CONFIG.ui.combat = CombatTrackerFFG;
    CONFIG.Combat.documentClass = CombatFFG;
    CONFIG.Combatant.documentClass = CombatantFFG;
    // override the token placeable object so we can control turn indicators
    CONFIG.Token.objectClass = TokenFFG;
    registerVehicleMinionTokens();
  }

  /**
   * Register action to take when a user removes a combatant from combat
   */
  game.settings.register(SYSTEM_ID, "removeCombatantAction", {
    name: game.i18n.localize("SWFFG.Settings.RemoveCombatantAction.Name"),
    hint: game.i18n.localize("SWFFG.Settings.RemoveCombatantAction.Hint"),
    scope: "world",
    config: false,
    default: "combatant_only",
    type: String,
    choices: {
      combatant_only: "Combatant Only",
      last_slot: "Last Slot",
      prompt: "Prompt",
    },
  });

  /**
   * Register the max value for characteristics and skills
   */
  game.settings.register(SYSTEM_ID, "maxAttribute", {
    name: game.i18n.localize("SWFFG.Settings.maxAttribute.Name"),
    hint: game.i18n.localize("SWFFG.Settings.maxAttribute.Hint"),
    scope: "world",
    config: false,
    default: 7,
    type: Number,
  });
  game.settings.register(SYSTEM_ID, "maxSkill", {
    name: game.i18n.localize("SWFFG.Settings.maxSkill.Name"),
    hint: game.i18n.localize("SWFFG.Settings.maxSkill.Hint"),
    scope: "world",
    config: false,
    default: 6,
    type: Number,
  });

  /**
   * Register compendiums for sources for purchasing and character creation
   */
  game.settings.register(SYSTEM_ID, "specializationCompendiums", {
    name: game.i18n.localize("SWFFG.Settings.Purchase.Specialization.Name"),
    hint: game.i18n.localize("SWFFG.Settings.Purchase.Specialization.Hint"),
    scope: "world",
    config: false,
    default: "world.oggdudespecializations",
    type: String,
  });
  game.settings.register(SYSTEM_ID, "signatureAbilityCompendiums", {
    name: game.i18n.localize("SWFFG.Settings.Purchase.SignatureAbility.Name"),
    hint: game.i18n.localize("SWFFG.Settings.Purchase.SignatureAbility.Hint"),
    scope: "world",
    config: false,
    default: "world.oggdudesignatureabilities",
    type: String,
  });
  game.settings.register(SYSTEM_ID, "forcePowerCompendiums", {
    name: game.i18n.localize("SWFFG.Settings.Purchase.ForcePower.Name"),
    hint: game.i18n.localize("SWFFG.Settings.Purchase.ForcePower.Hint"),
    scope: "world",
    config: false,
    default: "world.oggdudeforcepowers",
    type: String,
  });
  game.settings.register(SYSTEM_ID, "talentCompendiums", {
    name: game.i18n.localize("SWFFG.Settings.Purchase.Talent.Name"),
    hint: game.i18n.localize("SWFFG.Settings.Purchase.Talent.Hint"),
    scope: "world",
    config: false,
    default: "",
    type: String,
  });
  // backgrounds
  game.settings.register(SYSTEM_ID, "backgroundCompendiums", {
    name: game.i18n.localize("SWFFG.Settings.Purchase.Background.Name"),
    hint: game.i18n.localize("SWFFG.Settings.Purchase.Background.Hint"),
    scope: "world",
    config: false,
    default: "world.oggdudebackgrounds",
    type: String,
  });
  // obligations
  game.settings.register(SYSTEM_ID, "obligationCompendiums", {
    name: game.i18n.localize("SWFFG.Settings.Purchase.Obligation.Name"),
    hint: game.i18n.localize("SWFFG.Settings.Purchase.Obligation.Hint"),
    scope: "world",
    config: false,
    default: "world.oggdudeobligations",
    type: String,
  });
  // species
  game.settings.register(SYSTEM_ID, "speciesCompendiums", {
    name: game.i18n.localize("SWFFG.Settings.Purchase.Species.Name"),
    hint: game.i18n.localize("SWFFG.Settings.Purchase.Species.Hint"),
    scope: "world",
    config: false,
    default: "world.oggdudespecies",
    type: String,
  });
  // careers
  game.settings.register(SYSTEM_ID, "careerCompendiums", {
    name: game.i18n.localize("SWFFG.Settings.Purchase.Career.Name"),
    hint: game.i18n.localize("SWFFG.Settings.Purchase.Career.Hint"),
    scope: "world",
    config: false,
    default: "world.oggdudecareers",
    type: String,
  });
  // motivations
  game.settings.register(SYSTEM_ID, "motivationCompendiums", {
    name: game.i18n.localize("SWFFG.Settings.Purchase.Motivation.Name"),
    hint: game.i18n.localize("SWFFG.Settings.Purchase.Motivation.Hint"),
    scope: "world",
    config: false,
    default: "world.oggdudemotivations",
    type: String,
  });
  // items
  game.settings.register(SYSTEM_ID, "itemCompendiums", {
    name: game.i18n.localize("SWFFG.Settings.Purchase.Item.Name"),
    hint: game.i18n.localize("SWFFG.Settings.Purchase.Item.Hint"),
    scope: "world",
    config: false,
    default: "world.oggdudeweapons,world.oggdudearmor,world.oggdudegear,world.oggdudearmorattachments,world.oggdudegenericattachments,world.oggdudeweaponattachments,world.oggdudearmormods,world.oggdudegenericmods,world.oggdudeweaponmods",
    type: String,
  });
  // defense dice setting
  game.settings.register(SYSTEM_ID, "useDefense", {
    name: game.i18n.localize("SWFFG.Settings.UseDefense.Name"),
    hint: game.i18n.localize("SWFFG.Settings.UseDefense.Hint"),
    scope: "client",
    config: false,
    default: true,
    type: Boolean,
  });
   /**
   * Register roll simulation mode
   */
  game.settings.register(SYSTEM_ID, "displaySimulation", {
    name: game.i18n.localize("SWFFG.Settings.Simulate.Name"),
    hint: game.i18n.localize("SWFFG.Settings.Simulate.Hint"),
    scope: "world",
    config: false,
    default: "GM",
    type: String,
    choices: {
      GM: "GM Only",
      All: "All Players",
      None: "None",
    },
  });


  /**
   * Set an initiative formula for the system
   * @type {String}
   */
  // Register initiative rule
  game.settings.register(SYSTEM_ID, "initiativeRule", {
    name: game.i18n.localize("SWFFG.InitiativeMode"),
    hint: game.i18n.localize("SWFFG.InitiativeModeHint"),
    scope: "world",
    config: false,
    default: "v",
    type: String,
    choices: {
      v: game.i18n.localize("SWFFG.SkillsNameVigilance"),
      c: game.i18n.localize("SWFFG.SkillsNameCool"),
    },
    onChange: (rule) => _setffgInitiative(rule),
  });
  _setffgInitiative(game.settings.get(SYSTEM_ID, "initiativeRule"));

  function _setffgInitiative(initMethod) {
    let formula;
    switch (initMethod) {
      case "v":
        formula = "Vigilance";
        break;

      case "c":
        formula = "Cool";
        break;
    }

    CONFIG.Combat.initiative = {
      formula: formula,
      decimals: 2,
    };
    if (canvas) {
      if (canvas?.groupmanager?.window) {
        canvas.groupmanager.window.render(true);
      }
    }
  }

  async function gameSkillsList() {
    game.settings.register(SYSTEM_ID, "arraySkillList", {
      name: "Skill List",
      scope: "world",
      default: defaultSkillList,
      config: false,
      type: Object,
      onChange: SettingsHelpers.debouncedReload,
    });

    let skillList = await parseSkillList();
    try {
      CONFIG.FFG.alternateskilllists = skillList;

      let skillChoices = {};

      skillList.forEach((list) => {
        skillChoices[list.id] = list.id;
      });

      game.settings.register(SYSTEM_ID, "skilltheme", {
        name: game.i18n.localize("SWFFG.SettingsSkillTheme"),
        hint: game.i18n.localize("SWFFG.SettingsSkillThemeHint"),
        scope: "world",
        config: false,
        default: "starwars",
        type: String,
        onChange: SettingsHelpers.debouncedReload,
        choices: skillChoices,
      });

      if (game.settings.get(SYSTEM_ID, "skilltheme") !== "starwars") {
        const altSkills = JSON.parse(JSON.stringify(CONFIG.FFG.alternateskilllists.find((list) => list.id === game.settings.get(SYSTEM_ID, "skilltheme")).skills));

        let skills = {};
        Object.keys(altSkills).forEach((skillKey) => {
          if (altSkills?.[skillKey]?.value) {
            skills[skillKey] = { ...altSkills[skillKey] };
          } else {
            skills[skillKey] = { value: skillKey, ...altSkills[skillKey] };
          }
        });

        const sorted = Object.keys(skills).sort(function (a, b) {
          const x = game.i18n.localize(skills[a].label);
          const y = game.i18n.localize(skills[b].label);

          return x < y ? -1 : x > y ? 1 : 0;
        });

        let ordered = {};
        sorted.forEach((skill) => {
          ordered[skill] = skills[skill];
        });

        CONFIG.FFG.skills = ordered;
        skillModifierTypes.forEach((modType) => {
          CONFIG.FFG.allowableModifierChoices[modType] = foundry.utils.duplicate(ordered);
        });
      }
    } catch (err) {
      console.error(err);
    }

    Hooks.on("createActor", (actor) => {
      if (actor.type !== "vehicle" && !isHomesteadType(actor.type)) {
        if (CONFIG.FFG?.alternateskilllists?.length) {
          let skilllist = game.settings.get(SYSTEM_ID, "skilltheme");
          try {
            let skills = JSON.parse(JSON.stringify(CONFIG.FFG.alternateskilllists.find((list) => list.id === skilllist)));
            CONFIG.logger.log(`Applying skill theme ${skilllist} to actor`);

            if (!Object.hasOwn(actor?.flags?.[SYSTEM_ID] ?? {}, 'ffgimportid') && JSON.stringify(Object.keys(skills.skills).sort()) !== JSON.stringify(Object.keys(actor.system.skills).sort())) {
              // only apply the skills if it wasn't an imported actor and the skills loaded are not the same
              actor.update({
                system: {
                  skills: skills.skills,
                },
              });
            }
          } catch (err) {
            CONFIG.logger.warn(err);
          }
        }
      }
    });

    Hooks.on("updateToken", async (tokenDocument, options, _diffData, _tokenId) => {
      if (Object.keys(options).includes('hidden')) {
        updateCombatTracker();
      }
    });

    Hooks.on("preCreateCombatant", async (combatant, context, options, combatantId) => {
      await combatant.parent?.handleCombatantAddition?.(combatant, context, options, combatantId);
    });
    CONFIG.FFG.preCombatDelete = Hooks.on("preDeleteCombatant", registerHandleCombatantRemoval);
  }

  await gameSkillsList();

  FFG.configureDice();
  FFG.configureVehicleRange();

  // define custom status effects
    const allSkillChanges = {
      boost: [],
      setback: [],
      upgrade: [],
      success: [],
    };
    for (const skill of Object.keys(CONFIG.FFG.skills)) {
      allSkillChanges['boost'].push({
        key: `system.skills.${skill}.boost`,
        ...EffectHelpers.changeType(),
        value: "1",
      });
      allSkillChanges['setback'].push({
        key: `system.skills.${skill}.setback`,
        ...EffectHelpers.changeType(),
        value: "1",
      });
      allSkillChanges['upgrade'].push({
        key: `system.skills.${skill}.upgrades`,
        ...EffectHelpers.changeType(),
        value: "1",
      });
      allSkillChanges['success'].push({
        key: `system.skills.${skill}.success`,
        ...EffectHelpers.changeType(),
        value: "1",
      });
    }

    // set up our own statuses
    CONFIG.statusEffects = [];
    CONFIG.statusEffects.push({
      id: "starwarsffg-defeated",
      img: `${SYSTEM_PATH}/images/status/defeated.svg`,
      name: "SWFFG.Status.Defeated",
      changes: [],
    });

    // one-time statuses
    CONFIG.statusEffects.push({
      id: "starwarsffg-boost-once",
      img: `${SYSTEM_PATH}/images/dice/${CONFIG.FFG.theme}/blue.png`,
      name: "SWFFG.Status.Boost.Next",
      changes: allSkillChanges['boost'],
      system: {
        duration: "once",
      }
    });
    CONFIG.statusEffects.push({
      id: "starwarsffg-setback-once",
      img: `${SYSTEM_PATH}/images/dice/${CONFIG.FFG.theme}/black.png`,
      name: "SWFFG.Status.Setback.Next",
      changes: allSkillChanges['setback'],
      system: {
        duration: "once",
      }
    });
    CONFIG.statusEffects.push({
      id: "starwarsffg-upgrade-once",
      img: `${SYSTEM_PATH}/images/dice/${CONFIG.FFG.theme}/yellow.png`,
      name: "SWFFG.Status.Upgrade.Next",
      changes: allSkillChanges['upgrade'],
      system: {
        duration: "once",
      }
    });
    CONFIG.statusEffects.push({
      id: "starwarsffg-success-once",
      img: `${SYSTEM_PATH}/images/dice/${CONFIG.FFG.theme}/success.png`,
      name: "SWFFG.Status.Success.Next",
      changes: allSkillChanges['success'],
      system: {
        duration: "once",
      }
    });
    CONFIG.statusEffects.push({
      id: "starwarsffg-heavy-cover",
      img: "icons/equipment/shield/buckler-wooden-boss-lightning.webp",
      name: "SWFFG.Status.Cover.Heavy",
      changes: [
        {
          key: "system.stats.defence.melee",
          ...EffectHelpers.changeType(),
          value: "2",
        },
        {
          key: "system.stats.defence.ranged",
          ...EffectHelpers.changeType(),
          value: "2",
        },
      ],
    });
    CONFIG.statusEffects.push({
      id: "starwarsffg-disoriented",
      img: `${SYSTEM_PATH}/images/status/disoriented.svg`,
      name: "SWFFG.Status.Disoriented",
      changes: allSkillChanges['setback'],
    });
    CONFIG.statusEffects.push({
      id: "starwarsffg-immobilized",
      img: `${SYSTEM_PATH}/images/status/immobilized.svg`,
      name: "SWFFG.Status.Immobilized",
      changes: [],
    });
    CONFIG.statusEffects.push({
      id: "starwarsffg-staggered",
      img: `${SYSTEM_PATH}/images/status/staggered.svg`,
      name: "SWFFG.Status.Staggered",
      changes: [],
    });
    // combat-length statuses
    CONFIG.statusEffects.push({
      id: "starwarsffg-boost-combat",
      img: `${SYSTEM_PATH}/images/status/blue.png`,
      name: "SWFFG.Status.Boost.Combat",
      changes: allSkillChanges['boost'],
      system: {
        duration: "combat",
      }
    });
    CONFIG.statusEffects.push({
      id: "starwarsffg-setback-combat",
      img: `${SYSTEM_PATH}/images/status/black.png`,
      name: "SWFFG.Status.Setback.Combat",
      changes: allSkillChanges['setback'],
      system: {
        duration: "combat",
      }
    });
    CONFIG.statusEffects.push({
      id: "starwarsffg-upgrade-combat",
      img: `${SYSTEM_PATH}/images/status/yellow.png`,
      name: "SWFFG.Status.Upgrade.Combat",
      changes: allSkillChanges['upgrade'],
      system: {
        duration: "combat",
      }
    });
    CONFIG.statusEffects.push({
      id: "starwarsffg-success-combat",
      img: `${SYSTEM_PATH}/images/status/success.png`,
      name: "SWFFG.Status.Success.Combat",
      changes: allSkillChanges['success'],
      system: {
        duration: "combat",
      }
    });

  // Register sheet application classes
  const { DocumentSheetConfig } = foundry.applications.apps;
  DocumentSheetConfig.unregisterSheet(Actor, "core", foundry.appv1.sheets.ActorSheet);
  DocumentSheetConfig.registerSheet(Actor, "ffg", ActorSheetFFGV2, {
    makeDefault: true,
    label: game.i18n.localize("SWFFG.UI.Root.ActorSheet"),
  });
  DocumentSheetConfig.registerSheet(Actor, "ffg", AdversarySheetFFGV2, {
    types: ["character"],
    label: game.i18n.localize("SWFFG.UI.Root.AdversarySheet"),
  });
  DocumentSheetConfig.unregisterSheet(Item, "core", foundry.appv1.sheets.ItemSheet);
  DocumentSheetConfig.registerSheet(Item, "ffg", ItemSheetFFGV2, {
    makeDefault: true,
    label: game.i18n.localize("SWFFG.UI.Root.ItemSheet"),
  });

  // Add utilities to the global scope, this can be useful for macro makers
  window.DicePoolFFG = DicePoolFFG;

  // add back in the select helper (under a new name, so we don't get warnings)
  Handlebars.registerHelper({
    selectFfg: function (selected, options) {
      const escapedValue = RegExp.escape(Handlebars.escapeExpression(selected));
      const rgx = new RegExp(` value=["']${escapedValue}["']`);
      const html = options.fn(this);
      return html.replace(rgx, "$& selected");
    }
  });

  // Register Handlebars utilities
  Handlebars.registerHelper("ffgSystemId", () => SYSTEM_ID);
  Handlebars.registerHelper("ffgSystemPath", () => SYSTEM_PATH);
  Handlebars.registerHelper("ffgTemplate", path => `${SYSTEM_PATH}/templates/${path}`);
  Handlebars.registerHelper("ffgFlag", (doc, path) => foundry.utils.getProperty(doc?.flags?.[SYSTEM_ID] ?? {}, path));
  Handlebars.registerHelper("json", JSON.stringify);
  Handlebars.registerHelper("ffgTalentActivation", (value,label) => game.i18n.localize(talentActivationKey(value,label)));
  Handlebars.registerHelper("ffgQualityName", name => weaponQualityName(name,game.i18n.lang));
  Handlebars.registerHelper("ffgMedicalItemType", medicalItemType);
  Handlebars.registerHelper("ffgWeaponSuccessDamage", successes => weaponSuccessDamage(successes,tonioRulesEnabled()));

  // Allows {if X = Y} type syntax in html using handlebars
  Handlebars.registerHelper("iff", function (a, operator, b, opts) {
    var bool = false;
    switch (operator) {
      case "==":
        bool = a == b;
        break;
      case ">":
        bool = a > b;
        break;
      case "<":
        bool = a < b;
        break;
      case "!=":
        bool = a != b;
        break;
      case "contains":
        if (a && b) {
          bool = a.includes(b);
        } else {
          bool = false;
        }
        break;
      default:
        throw "Unknown operator " + operator;
    }

    if (bool) {
      return opts.fn(this);
    } else {
      return opts.inverse(this);
    }
  });

  Handlebars.registerHelper("renderMultiple", function (count, options) {
    let items = [];
    for (let i = 0; i < count; i += 1) {
      items.push(options.fn(this));
    }

    return new Handlebars.SafeString(items.join(""));
  });

  Handlebars.registerHelper("calculateSpecializationTalentCost", function (idString) {
    const id = parseInt(idString.replace("talent", ""), 10);

    const cost = (Math.trunc(id / 4) + 1) * 5;

    return cost;
  });

  Handlebars.registerHelper("calculateSignatureAbilityCost", function (idString) {
    const id = parseInt(idString.replace("upgrade", ""), 10);

    const cost = (Math.trunc(id / 4) + 2) * 5;

    return cost;
  });

  Handlebars.registerHelper("math", function (initialLvalue, operator, initialRvalue, _options) {
    let lvalue = initialLvalue;
    let rvalue = initialRvalue;
    lvalue = parseFloat(lvalue);
    rvalue = parseFloat(rvalue);

    return {
      "+": lvalue + rvalue,
      "-": lvalue - rvalue,
      "*": lvalue * rvalue,
      "/": lvalue / rvalue,
      "%": lvalue % rvalue,
    }[operator];
  });

  Handlebars.registerHelper("contains", function (obj1, property, value, opts) {
    let bool = false;
    if (Array.isArray(obj1) || obj1 instanceof Collection) {
      bool = obj1.some((e) => e[property] === value);
    } else if (typeof obj1 === "object") {
      bool = Object.keys(obj1).some(function (k) {
        return obj1[k][property] === value;
      });
    } else if (typeof obj1 === "string") {
      return obj1.includes(property);
    }

    if (bool) {
      return opts.fn(this);
    } else {
      return opts.inverse(this);
    }
  });

  Handlebars.registerHelper("keylen", function (obj) {
    try {
      return Object.keys(obj).length;
    } catch {
      return 0;
    }
  });

  Handlebars.registerHelper("in", function (value, array) {
    if (!Array.isArray(array)) {
      return false;
    }
    return array.indexOf(value) >= 0;
  });

  // Retained as a semantic template helper; V14 content is enriched before rendering.
  Handlebars.registerHelper("ffgDiceSymbols", text => text);

  Handlebars.registerHelper("object", function ({ hash }) {
    return hash;
  });
  Handlebars.registerHelper("array", function () {
    return Array.from(arguments).slice(0, arguments.length - 1);
  });

  Handlebars.registerHelper("defaultImage", function(img) {
    return ["icons/svg/mystery-man.svg", "icons/svg/item-bag.svg"].includes(img);
  });

  Handlebars.registerHelper('each_when', function(list, propName, value, options) {
    let result = '';
    for(let i = 0; i < list.length; ++i)
        if(list[i][propName] == value)
            result += options.fn({item: list[i]});

    return result.length > 0 ? result : options.inverse();
  });


  await TemplateHelpers.preload();
});

Hooks.on("renderChatInput", (app, _html, _data) => {
  if (app.id === "chat") {
    // add in the chat dice roller
    const rollButtonId = "ffgChatRoll";
    if (!document.querySelector(`#${rollButtonId}`)) {

      const rollButton = document.createElement("button");
      rollButton.id = rollButtonId;
      rollButton.type = "button";
      rollButton.classList.add("ui-control", "icon", "fa-light", "fa-dice-d20");

      rollButton.setAttribute("aria-label", game.i18n.localize("SWFFG.RollingDefaultTitle"));
      const rollPrivacyElement = document.querySelector("#message-modes, #roll-privacy");
      if (!rollPrivacyElement) return;
      // V14's split-button controls message modes, so keep the dice button beside it.
      rollPrivacyElement.after(rollButton);

      rollButton.onclick = async function () {
        const dicePool = new DicePoolFFG();
        let user = {
          data: game.user.system,
        };
        await DiceHelpers.displayRollDialog(user, dicePool, game.i18n.localize("SWFFG.RollingDefaultTitle"), "");
      }
    }
  }
});

Hooks.on("renderActorDirectory", (app, html) => {
  annotateNpcDirectory(app, html);
  if (app.id !== "actors") return;
  const actions = html.querySelector(".header-actions.action-buttons");
  if (!actions || actions.querySelector("#ffgCharacterWizard")) return;

  const manual = actions.querySelector('[data-action="createEntry"] span');
  if (manual) manual.textContent = game.i18n.localize("SWFFG.CharacterCreator.Entry.Manual");

  const icon = document.createElement("i");
  icon.className = "fa-solid fa-wand-magic-sparkles";
  icon.setAttribute("aria-hidden", "true");
  const label = document.createElement("span");
  label.textContent = game.i18n.localize("SWFFG.CharacterCreator.Entry.Button");
  const button = document.createElement("button");
  button.id = "ffgCharacterWizard";
  button.type = "button";
  button.className = "activate-wizard";
  if (!game.modules.get("swffg-compendium-bilingual-steelers-core_rule")?.active) {
    const reason = game.i18n.localize("SWFFG.CharacterCreator.Entry.CoreRequired");
    button.disabled = true;
    button.title = reason;
    button.setAttribute("aria-description", reason);
  }
  button.append(icon, label);
  actions.append(button);
  if (button.disabled) return;
  button.addEventListener("click", async () => {
    const existing = [...foundry.applications.instances.values()].find(instance => instance instanceof CharacterCreator);
    if (existing) return existing.bringToFront();
    if (!game.users.some(user => user.isGM && user.active)) {
      return ui.notifications.error(game.i18n.localize("SWFFG.CharacterCreator.Checks.GM"));
    }
    button.disabled = true;
    try {
      ui.notifications.info(game.i18n.localize("SWFFG.CharacterCreator.Entry.Loading"));
      await new CharacterCreator().render({force: true});
    } finally {
      button.disabled = false;
    }
  });
});

const openDataImporter=lazyApplication(()=>import('./importer/data-importer.js'));
const openSWAImporter=lazyApplication(()=>import('./importer/swa-importer.js'));
Hooks.on("renderCompendiumDirectory", (app, html, _data) => {
  const footer = html.querySelector(".directory-footer");
  if (!footer) return;
  if (game.user.isGM && !footer.querySelector(".og-character-import")) {
    const div = document.createElement("div");
    div.className = "og-character-import";
    div.innerHTML = `<hr><h4>${game.i18n.localize("SWFFG.UI.Root.Importers")}</h4>
    <button class="og-character" style="width:100%;margin-bottom:4px;">${game.i18n.localize("SWFFG.UI.Root.OggDudeImporter")}</button>
    <button class="swa-character" style="width:100%;margin-bottom:4px;">${game.i18n.localize("SWFFG.UI.Root.AdversariesImporter")}</button>`;
    footer.append(div);
    div.querySelector(".og-character")?.addEventListener("click", (event) => {
      event.preventDefault();
      void openDataImporter(event);
    });
    div.querySelector(".swa-character")?.addEventListener("click", (event) => {
      event.preventDefault();
      void openSWAImporter(event);
    });
  }

  let browserBtn = footer.querySelector(".swffg-open-browser");
  if (!browserBtn) {
    browserBtn = document.createElement("button");
    browserBtn.type = "button";
    browserBtn.className = "swffg-open-browser";
    browserBtn.style.width = "100%";
    browserBtn.innerHTML = `<i class="fas fa-book-open-reader"></i> ${game.i18n.localize("SWFFG.CompendiumBrowser.Open")}`;
    browserBtn.addEventListener("click", (event) => {
      event.preventDefault();
      new CompendiumBrowser().render(true);
    });
    footer.prepend(browserBtn);
  }

  if (game.user.isGM && !footer.querySelector(".swffg-open-artwork-review")) {
    const artworkButton = document.createElement("button");
    artworkButton.type = "button";
    artworkButton.className = "swffg-open-artwork-review";
    artworkButton.style.width = "100%";
    const icon = document.createElement("i");
    icon.className = "fa-solid fa-images";
    icon.setAttribute("aria-hidden", "true");
    artworkButton.append(icon, " ", game.i18n.localize("SWFFG.UI.ArtworkReview.Title"));
    artworkButton.addEventListener("click", async () => {
      try {
        const {openArtworkReview} = await import("./helpers/world-artwork-review.mjs");
        await openArtworkReview();
      } catch (error) {
        ui.notifications.error(error.message);
      }
    });
    browserBtn.after(artworkButton);

    const syncButton = document.createElement('button');
    syncButton.type = 'button';
    syncButton.className = 'swffg-sync-adversary-artwork';
    syncButton.style.width = '100%';
    const syncLabel = 'SWFFG.UI.AdversaryArtworkSync.';
    const syncIcon = document.createElement('i');
    syncIcon.className = 'fa-solid fa-arrows-rotate';
    syncIcon.setAttribute('aria-hidden', 'true');
    syncButton.append(syncIcon, ' ', game.i18n.localize(syncLabel + 'Title'));
    syncButton.addEventListener('click', async () => {
      const cursorState = document.documentElement.classList;
      const waiting = 'swffg-adversary-artwork-syncing';
      if (cursorState.contains(waiting)) return;
      cursorState.add(waiting);
      syncButton.disabled = true;
      syncButton.setAttribute('aria-busy', 'true');
      try {
        const result = await syncAdversaryEquipmentArtwork();
        if (result) ui.notifications.info(game.i18n.format(syncLabel + 'Result', result));
        else ui.notifications.warn(game.i18n.localize(syncLabel + 'Missing'));
      } catch (error) {
        console.error(error);
        ui.notifications.error(game.i18n.localize(syncLabel + 'Failed'));
      } finally {
        cursorState.remove(waiting);
        syncButton.removeAttribute('aria-busy');
        syncButton.disabled = false;
      }
    });
    artworkButton.after(syncButton);
  }
});

// Update chat messages with dice images
Hooks.on("renderChatMessageHTML", async (message, element) => {
  const html = $(element);
  const content = html.find(".message-content");
  if (content.length) {
    // Foundry v14 waits for chat images before sidebar navigation is ready.
    // Normalize saved roll cards before the asynchronous dice render copies their markup.
    for (const portrait of content[0].querySelectorAll('img.ffg-space-portrait[loading="lazy"]')) {
      portrait.loading = "eager";
    }
    content[0].innerHTML = await PopoutEditor.renderDiceImages(content[0].innerHTML);
  }
  // Bind request controls after the asynchronous dice markup replacement.
  game.ffg?.rollRequests?.render(message, element);

  html.on("click", ".ffg-pool-to-player", () => {
    const poolData = message.flags[SYSTEM_ID];

    const dicePool = new DicePoolFFG(poolData.dicePool);

    DiceHelpers.displayRollDialog(poolData.roll.data, dicePool, poolData.description, poolData.roll.skillName, poolData.roll.item, poolData.roll.flavor, poolData.roll.sound, null, {crew:poolData.roll.crew,autoFire:poolData.roll.autoFire,combatMode:poolData.roll.combatMode,shotMode:poolData.roll.shotMode,shotRange:poolData.roll.shotRange});
  });

  // collapse / expand item details
  html.find(".starwarsffg.item-card .summary").on("click", async (event) => {
    event.preventDefault();
    const li = $(event.currentTarget);
    const details = li.parent().children(".collapsible-content");
    const collapseButton = li.children(".collapse-toggle");
    // Toggle summary
    if (li.hasClass("expanded")) {
      details.slideUp(200, () => details.hide());
    } else {
      details.show();
      details.slideDown(200);
    }
    li.toggleClass("expanded");
    collapseButton.toggleClass("fa-chevron-down");
    collapseButton.toggleClass("fa-chevron-left");
  });

  // item card tooltips
  html.find(".starwarsffg.item-card .item-pill, .starwarsffg .specials .hover-tooltip").on("mouseover", (event) => {
    itemPillHover(event);
  });
});

// Handle crew registration
Hooks.on("dropActorSheetData", (...args) => {
    register_crew(...args);
});

function isCurrentVersionNullOrBlank(currentVersion) {
  return currentVersion === "null" || currentVersion === '' || currentVersion === null;
}

// Migrate saved legacy sheet selections to their ApplicationV2 counterparts.
// Foundry stores both a world default per Actor type and optional per-Actor overrides.
async function migrateV14ActorSheets() {
  if (!game.user.isGM || game.users.activeGM?.id !== game.user.id) return;

  const replacements = {
    "ffg.ActorSheetFFG": "ffg.ActorSheetFFGV2",
    "ffg.AdversarySheetFFG": "ffg.AdversarySheetFFGV2",
  };

  const defaults = foundry.utils.deepClone(game.settings.get("core", "sheetClasses"));
  let defaultsChanged = false;
  for (const [type, sheetId] of Object.entries(defaults.Actor ?? {})) {
    const replacement = replacements[sheetId];
    if (!replacement) continue;
    defaults.Actor[type] = replacement;
    defaultsChanged = true;
  }
  if (defaultsChanged) await game.settings.set("core", "sheetClasses", defaults);

  const updates = game.actors.reduce((updates, actor) => {
    const replacement = replacements[actor.getFlag("core", "sheetClass")];
    if (replacement) updates.push({_id: actor.id, "flags.core.sheetClass": replacement});
    return updates;
  }, []);
  if (updates.length) await CONFIG.Actor.documentClass.updateDocuments(updates, {render: false});

  if (defaultsChanged || updates.length) {
    CONFIG.logger.log(`Migrated ${updates.length} Actor sheet override(s) to ApplicationV2`);
  }
}

// Core Rule opens the species picker as a native DialogV2 without system classes.
Hooks.on("renderDialogV2", dialog => {
  if (dialog.title !== game.i18n.localize("SWFFG_CORE.UI.Pair045")) return;
  const fields = dialog.element.querySelectorAll(".dialog-content > label > select[required]");
  if (!fields.length) return;
  dialog.element.classList.add("starwarsffg", "themed", "ffg-species-choices-dialog");
  const skills = [...fields].filter(field => field.name.startsWith("skill-"));
  for (const field of fields) {
    const empty = field.querySelector('option[value=""]');
    if (!empty || empty.textContent) continue;
    empty.textContent = game.i18n.localize("SWFFG.CharacterCreator.tables.labels.Select") + "…";
    const index = skills.indexOf(field);
    if (skills.length > 1 && index >= 0) field.before(" " + (index + 1));
  }
});

// The Equipment module's market rules open an unclassified Foundry dialog.
Hooks.on("renderDialogV2", dialog => {
  if (dialog.title !== "Trouver des objets") return;
  const table = dialog.element?.querySelector(".dialog-content > section > table");
  if (table?.tBodies[0]?.rows[0]?.cells[0]?.textContent.trim() !== "0-1") return;
  dialog.element.classList.add("ffg-dialog", "ffg-market-rules-dialog");
});

// Handle migration duties
Hooks.once("ready", async () => {
  await migrateV14ActorSheets();
  SettingsHelpers.readyLevelSetting();

  // NOTE: the "currentVersion" will be updated in handleUpdate, preventing the code below from running in the future
  // this is intended to encourage migrating code to this file to clean up the main file
  const migrationComplete = await handleUpdate();

  const currentVersion = game.settings.get(SYSTEM_ID, "systemMigrationVersion");

  const isAlpha = game.system.version.includes("alpha");

  if (isAlpha && game.user.isGM) {
    await DialogV2.prompt({
      window: {title: game.i18n.localize("SWFFG.UI.Root.Warning")},
      content: game.i18n.localize("SWFFG.UI.Root.AlphaWarning"),
      ok: {label: game.i18n.localize("SWFFG.UI.Root.Understood")},
    });
  }

  if (migrationComplete && (isAlpha || isCurrentVersionNullOrBlank(currentVersion) || parseFloat(currentVersion) < parseFloat(game.system.version))) {
    CONFIG.logger.log(`Migrating to from ${currentVersion} to ${game.system.version}`);

    // Calculating wound and strain .value from .real_value is no longer necessary due to the Token._drawBar() override in swffg-main.js
    // This is a temporary migration check to transfer existing actors .real_value back into the correct .value location.
    game.actors.forEach((actor) => {
      if (actor.type === "character" || actor.type === "minion") {
        if (actor.system.stats.wounds.real_value != null) {
          actor.system.stats.wounds.value = actor.system.stats.wounds.real_value;
          game.actors.get(actor.id).update({ ["system.stats.wounds.real_value"]: null });
          CONFIG.logger.log("Migrated stats.wounds.value from stats.wounds.real_value");
          CONFIG.logger.log(actor.system.stats.wounds);
        }
        if (actor.system.stats.strain.real_value != null) {
          actor.system.stats.strain.value = actor.system.stats.strain.real_value;
          game.actors.get(actor.id).update({ ["system.stats.strain.real_value"]: null });
          CONFIG.logger.log("Migrated stats.strain.value from stats.strain.real_value");
          CONFIG.logger.log(actor.system.stats.strain);
        }

        // migrate all character to using current skill list if not default.
        let skilllist = game.settings.get(SYSTEM_ID, "skilltheme");

        if (CONFIG.FFG?.alternateskilllists?.length) {
          try {
            let skills = JSON.parse(JSON.stringify(CONFIG.FFG.alternateskilllists.find((list) => list.id === skilllist)));
            CONFIG.logger.log(`Applying skill theme ${skilllist} to actor ${actor.name}`);

            Object.keys(actor.system.skills).forEach((skill) => {
              if (!skills.skills[skill] && !actor.system.skills?.[skill]?.nontheme) {
                skills.skills[skill] = deleteDataField();
              } else {
                skills.skills[skill] = {
                  ...skills.skills[skill],
                  ...actor.system.skills[skill],
                };
              }
            });

            actor.update({
              data: {
                skills: skills.skills,
              },
            });
          } catch (err) {
            CONFIG.logger.warn(err);
          }
        }
      }
    });

    if (isAlpha || isCurrentVersionNullOrBlank(currentVersion) || parseFloat(currentVersion) < 1.1) {
      // Migrate alternate skill lists from file if found
      try {
        let skillList = [];

        let data = await foundry.applications.apps.FilePicker.browse("data", `worlds/${game.world.id}`, { bucket: null, extensions: [".json", ".JSON"], wildcard: false });
        if (data.files.includes(`worlds/${game.world.id}/skills.json`)) {
          // if the skills.json file is found AND the skillsList in setting is the default skill list then read the data from the file.
          // This will make sure that the data from the JSON file overwrites the data in the setting.
          if ((await game.settings.get(SYSTEM_ID, "arraySkillList")) === defaultSkillList) {
            const fileData = await fetch(`/worlds/${game.world.id}/skills.json`).then((response) => response.json());
            await game.settings.set(SYSTEM_ID, "arraySkillList", JSON.stringify(fileData));
            skillList = fileData;
          }
        } else {
          skillList = await parseSkillList();
        }

        CONFIG.FFG.alternateskilllists = skillList;
        if (game.settings.get(SYSTEM_ID, "skilltheme") !== "starwars") {
          const altSkills = JSON.parse(JSON.stringify(CONFIG.FFG.alternateskilllists.find((list) => list.id === game.settings.get(SYSTEM_ID, "skilltheme")).skills));

          let skills = {};
          Object.keys(altSkills).forEach((skillKey) => {
            if (altSkills?.[skillKey]?.value) {
              skills[skillKey] = { ...altSkills[skillKey] };
            } else {
              skills[skillKey] = { value: skillKey, ...altSkills[skillKey] };
            }
          });

          const sorted = Object.keys(skills).sort(function (a, b) {
            const x = game.i18n.localize(skills[a].abrev);
            const y = game.i18n.localize(skills[b].abrev);

            return x < y ? -1 : x > y ? 1 : 0;
          });

          let ordered = {};
          sorted.forEach((skill) => {
            ordered[skill] = skills[skill];
          });

          CONFIG.FFG.skills = ordered;
        }
      } catch (err) {
        CONFIG.logger.error(err);
      }
    }
    // migrate embedded items
    if (isAlpha || isCurrentVersionNullOrBlank(currentVersion) || parseFloat(currentVersion) < 1.8) {
      ui.notifications.info(game.i18n.localize("SWFFG.UI.Root.MigratingEmbedded"));
      

      // items owned by actors
      game.actors.forEach((actor) => {
        let update_data = [];
        actor.items.forEach((item) => {
          let updated_item = item.toObject(true);
          if (["weapon", "armour", "shipweapon"].includes(item.type)) {
            // iterate over attachments and modifiers on the item
            updated_item.system.itemmodifier.map((modifier) => {
              if (modifier !== null && Object.hasOwn(modifier ?? {}, 'data')) {
                modifier.system = modifier.data;
                delete modifier.data;
              }
            });

            updated_item.system.itemattachment.map((attachment) => {
              if (attachment !== null && Object.hasOwn(attachment, 'data')) {
                attachment.system = attachment.data;
                delete attachment.data;
              }
            });
            // push the updated items to the list of items to update
            update_data.push(updated_item);
          }
        });
        if (!foundry.utils.isEmpty(update_data)) {
          // persist the changes for items owned by this actor to the DB
          actor.update({items: update_data});
        }
      });
      // move on to items in the world
      game.items.forEach((item) => {
        let updated = false;
        let updated_item = item.toObject(true);
        if (["weapon", "armour", "shipweapon"].includes(item.type)) {
          // iterate over attachments and modifiers on the item
          updated_item.system.itemmodifier.map((modifier) => {
            if (Object.hasOwn(modifier ?? {}, 'data')) {
              updated = true;
              modifier.system = modifier.data;
              delete modifier.data;
            }
          });

          updated_item.system.itemattachment.map((attachment) => {
            if (Object.hasOwn(attachment, 'data')) {
              updated = true;
              attachment.system = attachment.data;
              delete attachment.data;
            }
          });
        }
        if (updated && !foundry.utils.isEmpty(updated_item)) {
          // persist the changes to the DB
          item.update(updated_item);
        }
      });
      
      ui.notifications.info(game.i18n.localize("SWFFG.UI.Root.EmbeddedMigrated"));
    }

    // migrate compendiums and flags
    if (isAlpha || isCurrentVersionNullOrBlank(currentVersion) || parseFloat(currentVersion) < 1.61) {
      ui.notifications.info(game.i18n.format("SWFFG.UI.Root.MigratingVersion", {version: game.system.version}), { permanent: true });

      try {

        // Copy old flags to new system scope
        FlagMigrationHelpers.migrateFlags()

        ui.notifications.info(game.i18n.format("SWFFG.UI.Root.VersionMigrated", {version: game.system.version}), { permanent: true });
      } catch (err) {
        CONFIG.logger.error(`Error during system migration`, err);
      }
    }
    if (isAlpha || isCurrentVersionNullOrBlank(currentVersion) || parseFloat(currentVersion) < 1.805) {
      // update skill sets
      ui.notifications.info(game.i18n.localize("SWFFG.UI.Root.UpdatingSkillGroups"));
      try {
        const skillTheme = game.settings.get(SYSTEM_ID, "skilltheme");
        if (skillTheme === 'starwars') {
          const skills = CONFIG.FFG.alternateskilllists.find((list) => list.id === skillTheme).skills;
          const actors = game.actors.filter(i => i.type === 'character' || i.type === 'minion');
          for (const actor of actors) {
            for (const skillName of Object.keys(actor.system.skills)) {
              let skillData = actor.system.skills[skillName];
              if (skillData.type !== skills[skillName].type) {
                skillData.type = skills[skillName].type;
                await actor.update({[`system.skills.${skillName}.type`]: skillData.type});
              }
            }
          }
        }
      } catch (error) {
        CONFIG.logger.warn(error);
      }
      ui.notifications.info(game.i18n.localize("SWFFG.UI.Root.SkillGroupsUpdated"));
    }
  }

  // enable functional testing
  if (game.user.isGM && window.location.href.includes("localhost") && game?.data?.system?.data?.test) {
    const command = `
      const testing = import('/${SYSTEM_PATH}/tests/ffg-tests.js').then((mod) => {
      const tester = new mod.default();
      tester.render(true);
    });
    `;

    const macro = {
      name: "Functional Testing",
      type: "script",
      command: command,
    };

    const macroExists = game.macros.find((m) => m.name === macro.name);
    if (!macroExists) {
      Macro.create(macro);
    }
  }

  // Wait to register hotbar drop hook on ready so that modules could register earlier if they want to
  Hooks.on("hotbarDrop", async (bar, data, slot) => await createFFGMacro(bar, data, slot));
  Hooks.on("createMacro", async function (...args) {
    args[0] = await updateMacro(args[0]);
    return args;
  });

  Hooks.on("closeItemSheetFFG", (item) => {
    Hooks.call(`closeAssociatedTalent_${item.object._id}`, item);
  });

  Hooks.on("createItem", async (item, options, userId) => {
    if (userId != game.user.id) return
    // add talents from species to character
    if (item.isEmbedded && item.parent.documentName === "Actor") {
      const actor = item.actor
      if (item.type === "species" && actor.type === "character") {
        const toAdd = [];
        // talents
        for(const talentId of Object.keys(item.system.talents)) {
          const talentUuid = item.system.talents[talentId].source;
          const talent = await fromUuid(talentUuid);
          if (talent) {
            toAdd.push(talent);
          }
        }
        // abilities
        for(const abilityId of Object.keys(item.system.abilities)) {
          const abilityData = item.system.abilities[abilityId];
          const abilityItem = await new Item(
            {
              name: abilityData.name,
              type: "ability",
              system: {
                description: abilityData.system.description,
                fromSpecies: item.id,
              }
            },
            {
              temporary: true,
            },
          );
          toAdd.push(abilityItem);
        }
        if (toAdd.length > 0) {
          const created = await actor.createEmbeddedDocuments("Item", toAdd);
          created.forEach(created_item => {
            // mark the items as coming from a species
            created_item.update({flags: {[SYSTEM_ID]: {fromSpecies: true}}});
          });
        }
      }
    }
  });
  // data for _onDropItemCreate has system.encumbrance.adjusted = 0, despite it being proper in the item itself
  Hooks.on("deleteItem", async (item, options, userId) => {
    if (userId != game.user.id) return
    // remove talents, abilities added by species
    if (item.isEmbedded && item.parent.documentName === "Actor") {
      const actor = item.actor
      if (item.type === "species" && actor.type === "character") {
        const grantedXp = item.system.startingXP;
        const currentAvailable = actor.system.experience.available;
        const currentTotal = actor.system.experience.total;
        await actor.update({"system.experience": {
          available: currentAvailable - grantedXp,
          total: currentTotal - grantedXp,
        }});
        await xpLogUndo(
          actor,
          grantedXp,
          currentAvailable - grantedXp,
          currentTotal - grantedXp,
        );
        const toDelete = [];
        for(const talentId of Object.keys(item.system.talents)) {
          const speciesTalent = item.system.talents[talentId];
          const actorTalent = actor.items.find(i => i.name === speciesTalent.name && i.type === "talent");
          if (actorTalent) {
            toDelete.push(actorTalent.id);
          }
        }
        // build the abilities list
        for (const ability of actor.items.filter(i => i.type === "ability" && i.system?.fromSpecies === item.id)) {
          toDelete.push(ability.id);
        }
        if (toDelete.length > 0) {
          actor.deleteEmbeddedDocuments("Item", toDelete);
        }
      }
    }
  });

  // Display Destiny Pool

  // future functionality to allow multiple menu items to be passed to destiny pool
  let groupManager;
  const defaultDestinyMenu = [
    {
      name: game.i18n.localize("SWFFG.GroupManager"),
      icon: '<i class="fas fa-users"></i>',
      callback: () => (groupManager ??= new GroupManager()).render({force: true}),
      minimumRole: CONST.USER_ROLES.GAMEMASTER,
    },
    {
      name: game.i18n.localize("SWFFG.RequestDestinyRoll"),
      icon: '<i class="fas fa-dice-d20"></i>',
      callback: (_li) => {
        const messageText = `<button class="ffg-destiny-roll">${game.i18n.localize("SWFFG.DestinyPoolRoll")}</button>`;

        return ChatMessage.create({
          author: game.user.id,
          flags: {[SYSTEM_ID]: {destinyRequest: true}},
          content: messageText,
        });
      },
      minimumRole: CONST.USER_ROLES.GAMEMASTER,
    },
  ];
  const dTracker = new DestinyTracker(undefined, { menu: defaultDestinyMenu });

  dTracker.render(true);

  await migrateCrewRoleDefinitions();
  registerTokenControls();

  if (game.settings.get(SYSTEM_ID, "useGenericSlots")) {

    game.socket.on(SYSTEM_SOCKET, async (...args) => {
      const event_type = args[0].event;
      if (game.user.id === game.users.activeGM?.id) {
        if (event_type === "combat") {
          
          const data = args[0]?.data;
          
          const combat = game.combats.get(data.combatId);
          await combat.claimSlot(data.round, data.slot, data.combatantId);
        }
      } else if (event_type === "trackerRender") {
        
        const incomingCombatID = args[0].combatId;
        const incomingCombat = game.combats.get(incomingCombatID);
        incomingCombat.debounceRender();
        incomingCombat.setupTurns();
      }
    });


  }

  Hooks.on("refreshToken", (token) => {
    /*
    Used to render minion count
    */
    drawMinionCount(token);
    if (["character", "nemesis", "rival"].includes(token?.actor?.type)) {
      drawAdversaryCount(token);
    }
    return token;
  });
  Hooks.on("updateActor", (actor) => {
    if (!["minion", "vehicle"].includes(actor.type)) return;
    for (const token of actor.getActiveTokens()) drawMinionCount(token);
  });
  // set up support for Status Icon Counters
  const counterApi = game.modules.get("statuscounter")?.active;
  if (counterApi) {
    Hooks.on("updateActiveEffect", async function(effect, changed, options, userId) {
      if (userId !== game.user.id) return;
      const value = foundry.utils.getProperty(changed, "flags.statuscounter.counter.value");
      if (value === undefined) return;
      const changes = getActiveEffectChanges(effect);
      if (changes.every(change => change.value === value)) return;
      for (const change of changes) change.value = value;
      await effect.update(activeEffectChangesUpdate(changes));
    });
  }

  const turnMarkerConfigured = game.settings.get(SYSTEM_ID, "configuredTurnMarker");
  const combatTrackerConfig = game.settings.get("core", "combatTrackerConfig");
  if (combatTrackerConfig.turnMarker.enabled && !turnMarkerConfigured) {
    await game.settings.set(SYSTEM_ID, "configuredTurnMarker", true);
    combatTrackerConfig.turnMarker.enabled = false;
    await game.settings.set("core", "combatTrackerConfig", combatTrackerConfig);
  }

  // Only the active GM creates actors for player wizards.
  if (game.user.isGM) {
    game.socket.on(SYSTEM_SOCKET, async (message, senderId) => {
      if (game.users.activeGM?.id !== game.user.id || message?.eventType !== "pcWizard" ||
          !["createCharacterRequest", "createFinalActorRequest", "deleteCharacter"].includes(message.event)) return;
      const player = game.users.get(senderId);
      if (!player || !message.wizardId) return;
      if (message.event === "deleteCharacter") {
        await updateWizardPreview(player, message.wizardId, true);
        return;
      }
      if (!message.requestId) return;
      const preview = message.event === "createCharacterRequest";
      // A final draft remains disposable until the player commits it. Use a
      // separate queue so a late preview refresh cannot remove the draft.
      const id = preview ? message.wizardId : message.wizardId + ':' + message.requestId;
      const actor = await updateWizardPreview(player, id, false, {final: !preview});
      game.socket.emit(SYSTEM_SOCKET, {
        eventType: "pcWizard",
        event: preview ? "createCharacterResponse" : "createFinalActorResponse",
        actorId: actor.id,
        recipient: player.id,
        wizardId: message.wizardId,
        requestId: message.requestId,
      }, {recipients: [player.id]});
    });
  }
});

Hooks.once("diceSoNiceReady", (dice3d) => {
  let dicetheme = game.settings.get(SYSTEM_ID, "dicetheme");
  if (!dicetheme || dicetheme == "starwars") {
    dice3d.addSystem({ id: "swffg", name: "Star Wars FFG" }, true);

    //swffg dice
    dice3d.addDicePreset(
      {
        type: "da",
        labels: ["", "s", "s", "s\ns", "a", "a", "s\na", "a\na"],
        font: "SWRPG-Symbol-Regular",
        colorset: "green",
        system: "swffg",
      },
      "d8"
    );

    dice3d.addDicePreset(
      {
        type: "di",
        labels: ["", "f", "f\nf", "t", "t", "t", "t\nt", "f\nt"],
        font: "SWRPG-Symbol-Regular",
        colorset: "purple",
        system: "swffg",
      },
      "d8"
    );

    dice3d.addDicePreset(
      {
        type: "dp",
        labels: ["", "s", "s", "s\ns", "s\ns", "a", "s\na", "s\na", "s\na", "a\na", "a\na", "x"],
        font: "SWRPG-Symbol-Regular",
        colorset: "yellow",
        system: "swffg",
      },
      "d12"
    );

    dice3d.addDicePreset(
      {
        type: "dc",
        labels: ["", "f", "f", "f\nf", "f\nf", "t", "t", "f\nt", "f\nt", "t\nt", "t\nt", "y"],
        font: "SWRPG-Symbol-Regular",
        colorset: "red",
        system: "swffg",
      },
      "d12"
    );

    dice3d.addDicePreset(
      {
        type: "df",
        labels: ["\nz", "\nz", "\nz", "\nz", "\nz", "\nz", "z\nz", "\nZ", "\nZ", "Z\nZ", "Z\nZ", "Z\nZ"],
        font: "SWRPG-Symbol-Regular",
        colorset: "white-sw",
        system: "swffg",
      },
      "d12"
    );

    dice3d.addDicePreset(
      {
        type: "db",
        labels: ["", "", "s", "s  \n  a", "a  \n  a", "a"],
        font: "SWRPG-Symbol-Regular",
        colorset: "blue",
        system: "swffg",
      },
      "d6"
    );

    dice3d.addDicePreset(
      {
        type: "ds",
        labels: ["", "", "f", "f", "t", "t"],
        font: "SWRPG-Symbol-Regular",
        colorset: "black-sw",
        system: "swffg",
      },
      "d6"
    );
  } else {
    //genesys
    dice3d.addSystem({ id: "genesys", name: "Genesys" }, true);

    dice3d.addDicePreset(
      {
        type: "da",
        labels: ["", "s", "s", "s\ns", "a", "a", "s\na", "a\na"],
        font: "Genesys",
        colorset: "green",
        system: "genesys",
      },
      "d8"
    );

    dice3d.addDicePreset(
      {
        type: "di",
        labels: ["", "f", "f\nf", "h", "h", "h", "h\nh", "f\nh"],
        font: "Genesys",
        colorset: "purple",
        system: "genesys",
      },
      "d8"
    );

    dice3d.addDicePreset(
      {
        type: "dp",
        labels: ["", "s", "s", "s\ns", "s\ns", "a", "s\na", "s\na", "s\na", "a\na", "a\na", "t"],
        font: "Genesys",
        colorset: "yellow",
        system: "genesys",
      },
      "d12"
    );

    dice3d.addDicePreset(
      {
        type: "dc",
        labels: ["", "f", "f", "f\nf", "f\nf", "h", "h", "f\nh", "f\nh", "h\nh", "h\nh", "d"],
        font: "Genesys",
        colorset: "red",
        system: "genesys",
      },
      "d12"
    );

    dice3d.addDicePreset(
      {
        type: "df",
        labels: ["\nz", "\nz", "\nz", "\nz", "\nz", "\nz", "z\nz", "\nZ", "\nZ", "Z\nZ", "Z\nZ", "Z\nZ"],
        font: "SWRPG-Symbol-Regular",
        colorset: "white-sw",
        system: "genesys",
      },
      "d12"
    );

    dice3d.addDicePreset(
      {
        type: "db",
        labels: ["", "", "s", "s  \n  a", "a  \n  a", "a"],
        font: "Genesys",
        colorset: "blue",
        system: "genesys",
      },
      "d6"
    );

    dice3d.addDicePreset(
      {
        type: "ds",
        labels: ["", "", "f", "f", "h", "h"],
        font: "Genesys",
        colorset: "black-sw",
        system: "genesys",
      },
      "d6"
    );
  }

  //sw dice colors
  dice3d.addColorset({
    name: "yellow",
    description: game.i18n.localize("SWFFG.UI.Root.DiceYellow"),
    category: "Colors",
    foreground: "#000000",
    background: "#e1aa12",
  });

  dice3d.addColorset({
    name: "blue",
    description: game.i18n.localize("SWFFG.UI.Root.DiceBlue"),
    category: "Colors",
    foreground: "#000000",
    background: "#5789aa",
  });

  dice3d.addColorset({
    name: "red",
    description: game.i18n.localize("SWFFG.UI.Root.DiceRed"),
    category: "Colors",
    foreground: "#ffffff",
    background: "#7c151e",
  });

  dice3d.addColorset({
    name: "green",
    description: game.i18n.localize("SWFFG.UI.Root.DiceGreen"),
    category: "Colors",
    foreground: "#000000",
    background: "#127e12",
  });

  dice3d.addColorset({
    name: "purple",
    description: game.i18n.localize("SWFFG.UI.Root.DicePurple"),
    category: "Colors",
    foreground: "#ffffff",
    background: "#6d1287",
  });

  dice3d.addColorset({
    name: "black-sw",
    description: game.i18n.localize("SWFFG.UI.Root.DiceBlack"),
    category: "Colors",
    foreground: "#ffffff",
    background: "#000000",
  });

  dice3d.addColorset({
    name: "white-sw",
    description: game.i18n.localize("SWFFG.UI.Root.DiceWhite"),
    category: "Colors",
    foreground: "#000000",
    background: "#ffffff",
  });
});



Hooks.on("renderChatMessageHTML", renderCombatActions);



Hooks.once('ready',async()=>{const {installReviewedTalentHooks}=await import('./helpers/reviewed-talent-ui.js');installReviewedTalentHooks();});
