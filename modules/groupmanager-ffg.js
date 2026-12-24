import { SYSTEM_ID, SYSTEM_PATH } from "./system-id.mjs";
import { FormApplicationV2 } from "./applications/form-application-v2.js";
import { getRollMessageOptions } from "./helpers/chat.js";
import {grantXp} from "./helpers/advancement.js";
import {changeDestinyPool, setDestinyPoolSide} from "./helpers/reviewed-destiny.js";

const setting = key => game.settings.get(SYSTEM_ID, key);
const localize = key => game.i18n.localize(key);
const searchKey = text => String(text).normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase();

const CanvasLayerClass = foundry?.canvas?.layers?.CanvasLayer || CanvasLayer;
export class GroupManagerLayer extends CanvasLayerClass {
  static get layerOptions() {
    return mergeObject(super.layerOptions, {
      canDragCreate: false,
    });
  }
  /* -------------------------------------------- */
  /*  Methods
  /* -------------------------------------------- */

  activate() {
    super.activate();
  }

  deactivate() {
    super.deactivate();
  }

  async draw() {
    super.draw();
  }

  /* -------------------------------------------- */
}

export class GroupManager extends FormApplicationV2 {
  static PARTS = {form: {root: true, scrollable: [".ffg-group-roster"]}};

  constructor(...args) {
    super(...args);
    this.obligations = [];
    this.duties = [];
    this.rosterQuery = "";
  }

  static get defaultOptions() {
    return foundry.utils.mergeObject(super.defaultOptions, {
      classes: ["starwarsffg", "form", "ffg-group-manager"],
      closeOnSubmit: false,
      submitOnChange: false,
      popOut: true,
      editable: game.user.isGM,
      resizable: true,
      width: Math.min(780, window.innerWidth - 24),
      height: "auto",
      template: `${SYSTEM_PATH}/templates/group-manager.html`,
      id: "group-manager",
      title: game.i18n.localize("SWFFG.UI.Root.GroupManager"),
    });
  }

  /* -------------------------------------------- */

  _roster(mode) {
    const isGM = game.user.isGM;
    const actors = game.actors.filter(actor => actor.type === "character" && (isGM || actor.visible));
    const includeGM = setting("GMCharactersInGroupManager");
    const players = game.users.contents.filter(user => includeGM || !user.isGM);
    const activeActors = new Set(players.filter(user => user.active).map(user => user.character?.id));
    const roster = mode === "all" && isGM ? actors : actors.filter(actor =>
      mode === "owned" ? players.some(user => actor.testUserPermission(user, "OWNER")) : activeActors.has(actor.id));
    const collator = new Intl.Collator(game.i18n.lang, {sensitivity: "base", numeric: true});
    return roster.sort((left, right) => collator.compare(left.name, right.name));
  }

  getData() {
    const isGM = game.user.isGM;
    const configuredMode = setting("pcListMode");
    const mode = isGM ? this.rosterMode ?? configuredMode : configuredMode;
    this.obligations = [];
    this.duties = [];
    let obligationStart = 0;
    let dutyStart = 0;
    const group = this._roster(configuredMode);
    for (const actor of group) {
      obligationStart = this._addCharacterObligationDuty(actor, obligationStart, actor.system.obligationlist, "obligations");
      dutyStart = this._addCharacterObligationDuty(actor, dutyStart, actor.system.dutylist, "duties");
    }
    return {
      isGM, mode, rosterQuery: this.rosterQuery,
      characters: mode === configuredMode ? group : this._roster(mode),
      obligations: this.obligations, duties: this.duties,
      initiative: setting("initiativeRule"),
      dPool: {light: setting("dPoolLight"), dark: setting("dPoolDark")},
      labels: {light: setting("destiny-pool-light"), dark: setting("destiny-pool-dark")},
      theme: CONFIG.FFG.theme,
    };
  }

  activateListeners(html) {
    super.activateListeners(html);
    const root = html.get(0);
    const run = work => Promise.resolve().then(work).catch(error => ui.notifications.error(error.message));
    const rows = Array.from(root.querySelectorAll(".ffg-group-roster tr[data-character]"), row => ({
      row, name: searchKey(row.dataset.name),
    }));
    const visibleIds = () => rows.filter(({row}) => !row.hidden).map(({row}) => row.dataset.character);
    const noResults = root.querySelector(".ffg-group-no-results");
    const bulkXp = root.querySelector(".bulk-XP");
    const search = root.querySelector("[name=rosterQuery]");
    const filter = () => {
      const term = searchKey(search.value.trim());
      this.rosterQuery = search.value;
      let hasVisible = false;
      for (const {row, name} of rows) {
        row.hidden = !name.includes(term);
        if (!row.hidden) hasVisible = true;
      }
      noResults.hidden = !rows.length || hasVisible;
      if (bulkXp) bulkXp.disabled = !hasVisible;
    };
    search.addEventListener("input", filter);
    filter();

    html.find(".ffg-group-open-actor").click(event => {
      const actor = game.actors.get(event.currentTarget.dataset.character);
      if (actor?.visible || game.user.isGM) return run(() => actor?.sheet?.render({force: true}));
    });
    if (!this.isEditable || !game.user.isGM) return;
    html.find("[name=rosterMode]").change(event => {
      const mode = event.currentTarget.value;
      if (!["active", "owned", "all"].includes(mode)) return;
      this.rosterMode = mode;
      return run(() => this.render());
    });
    html.find(".initiative-mode").change(event => {
      const select = event.currentTarget;
      const rule = select.value;
      if (!["v", "c"].includes(rule)) return;
      const mode = select.selectedOptions[0]?.textContent.trim();
      return run(async () => {
        await game.settings.set(SYSTEM_ID, "initiativeRule", rule);
        ui.notifications.info(game.i18n.format("SWFFG.UI.Root.InitiativeModeChanged", {mode}));
      });
    });
    html.find("[data-destiny-side]").change(event => {
      const input = event.currentTarget;
      const value = input.valueAsNumber;
      return run(async () => {
        try {
          await setDestinyPoolSide(input.dataset.destinySide, value);
        } catch (error) {
          input.value = setting(input.dataset.destinySide === "light" ? "dPoolLight" : "dPoolDark");
          throw error;
        }
      });
    });
    html.find("[data-flip-destiny]").click(event => {
      const light = event.currentTarget.dataset.flipDestiny === "light" ? -1 : 1;
      return run(() => changeDestinyPool(light, -light));
    });
    html.find(".add-XP").click(event => {
      const id = event.currentTarget.dataset.character;
      return run(() => this._grantXP([id]));
    });
    html.find(".bulk-XP").click(() => run(() => this._grantXP(visibleIds())));
    html.find(".obligation-button").click(() => run(() => this._rollObligation()));
    html.find(".duty-button").click(() => run(() => this._rollDuty()));
  }

  _addCharacterObligationDuty(character, initialRangeStart, list, type) {
    let rangeStart = initialRangeStart;
    try {
      Object.values(list ?? {}).forEach((item) => {
        const magnitude = Number(item?.magnitude);
        if (!Number.isSafeInteger(magnitude) || magnitude <= 0) return;
        const rangeEnd = rangeStart + magnitude;
        this[type].push({
          playerId: character.id,
          name: character.name,
          type: item.type,
          magnitude,
          rangeStart: rangeStart + 1,
          rangeEnd: rangeEnd,
        });
        rangeStart = rangeEnd;
      });
    } catch {
      CONFIG.logger.warn(`Unable to add player ${character.name} `);
    }
    return rangeStart;
  }

  async _rollObligation() {
    return this._rollTable(this.obligations, game.i18n.localize("SWFFG.DescriptionObligation"));
  }

  async _rollDuty() {
    return this._rollTable(this.duties, game.i18n.localize("SWFFG.DescriptionDuty"));
  }

  async _rollTable(table, type) {
    let r = new Roll("1d100");
    await r.evaluate();
    const rollOptions = game.settings.get(SYSTEM_ID, "privateTriggers") ? getRollMessageOptions("gm") : {};
    r.toMessage(
      {
        flavor: `${game.i18n.localize("SWFFG.Rolling")} ${type}...`,
      },
      rollOptions
    );
    let filteredTable = table.filter((entry) => entry.rangeStart <= r.total && r.total <= entry.rangeEnd);
    let tableResult = filteredTable?.length ? `${filteredTable[0].type} ${type} ${game.i18n.localize("SWFFG.Triggered")} ${game.i18n.localize("SWFFG.For")} @Actor[${filteredTable[0].playerId}]{${filteredTable[0].name}}` : `${game.i18n.localize("SWFFG.OptionValueNo")} ${type} ${game.i18n.localize("SWFFG.Triggered")}`;
    let messageOptions = {
      author: game.user.id,
      content: tableResult,
    };
    if (game.settings.get(SYSTEM_ID, "privateTriggers")) {
      messageOptions.whisper = ChatMessage.getWhisperRecipients("GM");
    }
    ChatMessage.create(messageOptions);
  }

  async _grantXP(ids) {
    if (!game.user.isGM || this._xpGrantOpen) return;
    const recipients = [...new Set(ids)].map(id => game.actors.get(id)).filter(actor => actor?.type === "character");
    if (!recipients.length) return;
    this._xpGrantOpen = true;
    try {
      const content = await foundry.applications.handlebars.renderTemplate(`${SYSTEM_PATH}/templates/grant-xp.html`, {
        recipients: recipients.map(actor => ({name: actor.name, available: actor.system.experience.available})),
      });
      const grant = await foundry.applications.api.DialogV2.wait({
        classes: ["starwarsffg", "themed", "ffg-group-xp"],
        window: {title: localize("SWFFG.GrantXP")},
        content,
        buttons: [
          {action: "grant", label: localize("SWFFG.GrantXP"), icon: "fa-solid fa-check", default: true,
            callback: (_event, button) => {
              const fields = new FormData(button.form);
              return {amount: Number(fields.get("amount")), note: String(fields.get("note") ?? "").trim()};
            }},
          {action: "cancel", label: localize("SWFFG.Cancel")},
        ],
      });
      if (!grant || typeof grant !== "object" || !game.user.isGM) return;
      if (!Number.isSafeInteger(grant.amount) || grant.amount <= 0) {
        return ui.notifications.warn(localize("SWFFG.GroupOverview.InvalidXP"));
      }
      const failures = [];
      for (const actor of recipients) {
        try {
          if (game.actors.get(actor.id) !== actor || !await grantXp(actor, grant.amount, grant.note)) {
            failures.push(actor.name);
            continue;
          }
          ui.notifications.info(game.i18n.format("SWFFG.UI.Root.GrantedXP", {amount: grant.amount, name: actor.name}));
        } catch (error) {
          failures.push(actor.name);
          CONFIG.logger.error(error);
        }
      }
      if (failures.length) ui.notifications.error(game.i18n.format("SWFFG.GroupOverview.XPFailed", {names: failures.join(", ")}));
      if (this.rendered) await this.render();
    } finally {
      this._xpGrantOpen = false;
    }
  }
}

let refreshFrame;
function refreshGroupManager() {
  const app = foundry.applications.instances.get("group-manager");
  if (!app?.rendered) return;
  refreshFrame ??= requestAnimationFrame(() => {
    refreshFrame = undefined;
    if (app.rendered) void app.render();
  });
}

for (const hook of ["renderPlayerList", "createActor", "updateActor", "deleteActor", "updateUser"]) {
  Hooks.on(hook, refreshGroupManager);
}
for (const hook of ["createSetting", "updateSetting"]) {
  Hooks.on(hook, document => {
    if (["dPoolLight", "dPoolDark", "destiny-pool-light", "destiny-pool-dark", "pcListMode", "GMCharactersInGroupManager", "initiativeRule"]
      .some(key => document.key === `${SYSTEM_ID}.` + key)) refreshGroupManager();
  });
}
