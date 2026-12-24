import { SYSTEM_ID, SYSTEM_PATH } from "../system-id.mjs";
import { FormApplicationV2 } from "../applications/form-application-v2.js";
class ffgSettings extends FormApplicationV2 {
  getData(acceptableSettings) {
    const canConfigure = game.user.can("SETTINGS_MODIFY");
    let includeSettings = [];
    for (const setting of game.settings.settings) {
      if (acceptableSettings.includes(setting[0])) {
        const s = foundry.utils.duplicate(setting[1]);
        s.name = game.i18n.localize(s.name);
        s.hint = game.i18n.localize(s.hint);
        s.value = game.settings.get(s.namespace, s.key);
        s.type = typeof setting[1].type === "function" ? setting[1].type.name : "String";
        s.isCheckbox = setting[1].type === Boolean;
        s.isSelect = s.choices !== undefined;
        s.isRange = setting[1].type === Number && s.range;
        includeSettings.push(s);
      }
    }

    const data = {
      system: {title: game.system.title, menus: [], settings: includeSettings},
    };

    // Return data
    return {
      user: game.user,
      canConfigure: canConfigure,
      systemTitle: game.system.title,
      data: data,
    };
  }

  /** @override */
  async _updateObject(event, formData) {
    for (let [k, v] of Object.entries(foundry.utils.flattenObject(formData))) {
      let s = game.settings.settings.get(k);
      let current = game.settings.get(s.namespace, s.key);
      if (v !== current) {
        await game.settings.set(s.namespace, s.key, v);
      }
    }
  }
}

export class rulesetSettings extends ffgSettings {
  static get defaultOptions() {
    return foundry.utils.mergeObject(super.defaultOptions, {
      id: "ruleset-settings",
      classes: ["starwarsffg", "ruleset-settings"],
      title: `${game.i18n.localize("SWFFG.Settings.ruleset.Title")}`,
      template: `${SYSTEM_PATH}/templates/dialogs/ffg-ui-settings.html`,
    });
  }

  getData(_options) {
    const includeSettingsNames = [
        `${SYSTEM_ID}.ui-uitheme`,
        `${SYSTEM_ID}.displaySimulation`,
        `${SYSTEM_ID}.enableTonioCustomRules`,
        `${SYSTEM_ID}.dicetheme`,
        `${SYSTEM_ID}.vehicleRangeBand`,
        `${SYSTEM_ID}.skilltheme`,
        `${SYSTEM_ID}.enableForceDie`,
    ];
    return super.getData(includeSettingsNames);
  }
}

export class combatSettings extends ffgSettings {
  static get defaultOptions() {
    return foundry.utils.mergeObject(super.defaultOptions, {
      id: "combat-settings",
      classes: ["starwarsffg", "combat-settings"],
      title: `${game.i18n.localize("SWFFG.Settings.combat.Title")}`,
      template: `${SYSTEM_PATH}/templates/dialogs/ffg-ui-settings.html`,
    });
  }

  getData(_options) {
    const includeSettingsNames = [
      `${SYSTEM_ID}.useGenericSlots`,
      `${SYSTEM_ID}.initiativeRule`,

      `${SYSTEM_ID}.useDefense`,
    ];
    return super.getData(includeSettingsNames);
  }
}

export class actorSettings extends ffgSettings {
  static get defaultOptions() {
    return foundry.utils.mergeObject(super.defaultOptions, {
      id: "actor-settings",
      classes: ["starwarsffg", "actor-settings"],
      title: `${game.i18n.localize("SWFFG.Settings.actor.Title")}`,
      template: `${SYSTEM_PATH}/templates/dialogs/ffg-ui-settings.html`,
    });
  }

  getData(_options) {
    const includeSettingsNames = [
      `${SYSTEM_ID}.enableSoakCalc`,
      `${SYSTEM_ID}.talentSorting`,
      `${SYSTEM_ID}.showMinionCount`,
      `${SYSTEM_ID}.showAdversaryCount`,
      `${SYSTEM_ID}.adversaryItemName`,
      `${SYSTEM_ID}.maxAttribute`,
      `${SYSTEM_ID}.maxSkill`,
      `${SYSTEM_ID}.medItemName`,
    ];
    return super.getData(includeSettingsNames);
  }
}

export class xpSpendingSettings extends ffgSettings {
  static get defaultOptions() {
    return foundry.utils.mergeObject(super.defaultOptions, {
      id: "xpSpending",
      classes: ["starwarsffg", "xpSpending"],
      title: `${game.i18n.localize("SWFFG.Settings.xpSpending.Title")}`,
      template: `${SYSTEM_PATH}/templates/dialogs/ffg-ui-settings.html`,
    });
  }

  getData(_options) {
    const includeSettingsNames = [
      `${SYSTEM_ID}.specializationCompendiums`,
      `${SYSTEM_ID}.signatureAbilityCompendiums`,
      `${SYSTEM_ID}.forcePowerCompendiums`,
      `${SYSTEM_ID}.talentCompendiums`,
      `${SYSTEM_ID}.backgroundCompendiums`,
      `${SYSTEM_ID}.obligationCompendiums`,
      `${SYSTEM_ID}.speciesCompendiums`,
      `${SYSTEM_ID}.careerCompendiums`,
      `${SYSTEM_ID}.motivationCompendiums`,
      `${SYSTEM_ID}.itemCompendiums`,
      `${SYSTEM_ID}.notifyOnXpSpend`,
      `${SYSTEM_ID}.defaultObligation`,
      `${SYSTEM_ID}.defaultDuty`,
      `${SYSTEM_ID}.defaultMorality`,
      `${SYSTEM_ID}.maxRarity`,
      `${SYSTEM_ID}.allowRestricted`,
      `${SYSTEM_ID}.defaultCredits`,
    ];
    return super.getData(includeSettingsNames);
  }
}

export class localizationSettings extends ffgSettings {
  static get defaultOptions() {
    return foundry.utils.mergeObject(super.defaultOptions, {
      id: "localization",
      classes: ["starwarsffg", "localization"],
      title: `${game.i18n.localize("SWFFG.Settings.localization.Title")}`,
      template: `${SYSTEM_PATH}/templates/dialogs/ffg-ui-settings.html`,
    });
  }

  getData(_options) {
    const includeSettingsNames = [
      `${SYSTEM_ID}.skillSorting`,
      `${SYSTEM_ID}.destiny-pool-light`,
      `${SYSTEM_ID}.destiny-pool-dark`,
    ];
    return super.getData(includeSettingsNames);
  }
}

export class groupManagerSettings extends ffgSettings {
  static get defaultOptions() {
    return foundry.utils.mergeObject(super.defaultOptions, {
      id: "group-manager",
      classes: ["starwarsffg", "group-manager"],
      title: `${game.i18n.localize("SWFFG.Settings.groupManager.Title")}`,
      template: `${SYSTEM_PATH}/templates/dialogs/ffg-ui-settings.html`,
    });
  }

  getData(_options) {
    const includeSettingsNames = [
      `${SYSTEM_ID}.pcListMode`,
      `${SYSTEM_ID}.privateTriggers`,
      `${SYSTEM_ID}.GMCharactersInGroupManager`
    ];
    return super.getData(includeSettingsNames);
  }
}
