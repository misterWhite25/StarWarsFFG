import { SYSTEM_ID, SYSTEM_PATH } from "./system-id.mjs";
import { migrateLegacyTreeEffects } from "./migration/legacy-tree-effects.mjs";
import ModifierHelpers from "./helpers/modifiers.js";
import { ensureActiveEffectsV14 } from "./migration/active-effects-v14.js";

let pendingUpdate;

/**
 * Handles all logic related to migrating the system to a new version, including sending notifications
 * @returns {Promise<boolean>}
 */
export function handleUpdate() {
  if (!game.user?.isGM || game.users.activeGM?.id !== game.user.id) return Promise.resolve(false);
  return pendingUpdate ??= updateWorld().finally(() => { pendingUpdate = null; });
}

async function updateWorld() {
  const effectReport = await ensureActiveEffectsV14();
  if (effectReport) {
    CONFIG.logger.log("Foundry v14 Active Effect migration", effectReport);
    if (effectReport.failed.length) {
      ui.notifications.error(game.i18n.format("SWFFG.Migration.ActiveEffectsFailed", {count: effectReport.failed.length}), {permanent: true});
      return false;
    }
    if (effectReport.lockedPacks.length) CONFIG.logger.warn("Skipped locked or external compendiums", effectReport.lockedPacks);
  }
  const registeredVersion = game.settings.get(SYSTEM_ID, "systemMigrationVersion");
  const runningVersion = game.system.version;
  if (registeredVersion !== runningVersion) {
    if (!await handleMigration(registeredVersion)) return false;
    await sendChanges(runningVersion);
    await game.settings.set(SYSTEM_ID, "systemMigrationVersion", runningVersion);
  }
  return true;
}

/**
 * Handles migration logic for the system
 * @param oldVersion - version previously run (from the settings)
 * @returns {Promise<boolean>}
 */
async function handleMigration(oldVersion) {
  // Tonio uses an independent 0.x version sequence, not the upstream 1.x schema.
  // Only upstream worlds should run these historical conversions.
  const upstreamVersion = parseFloat(oldVersion);
  if (upstreamVersion >= 1 && upstreamVersion < 1.901) {
    await migrateTo1_901();
  }
  if (upstreamVersion >= 1 && upstreamVersion < 1.906) {
    await migrateTo1_906();
  }
  if (upstreamVersion >= 1 && upstreamVersion < 1.907) {
    try {
      await migrateLegacyXpHistory();
      await migrateTo1907();
    } catch (error) {
      CONFIG.logger.error("Legacy 1.907 migration failed", error);
      ui.notifications.error(game.i18n.localize("SWFFG.UI.Root.LegacyMigrationFailed"));
      return false;
    }
  }
  await warnTheme();
  return true;
}

/**
 * Sends a notification to all users in the game that the system has been updated
 * @param newVersion - version currently running (from game.system.version)
 * @returns {Promise<void>}
 */
async function sendChanges(newVersion) {
  const template = `${SYSTEM_PATH}/templates/notifications/new_version.html`;
  const html = await foundry.applications.handlebars.renderTemplate(template, { version: newVersion });
  const messageData = {
    author: game.user.id,
    style: CONST.CHAT_MESSAGE_STYLES.OTHER,
    content: html,
  };
  await ChatMessage.create(messageData);
}

/**
 * Notify users if they are using the now-retired theme
 * @returns {Promise<void>}
 */
async function warnTheme() {
  if (game.settings.get(SYSTEM_ID, "ui-uitheme") === "default") {
    const messageData = {
      author: game.user.id,
      style: CONST.CHAT_MESSAGE_STYLES.OTHER,
      content: game.i18n.localize("SWFFG.UI.Root.UnsupportedTheme"),
    };
    await ChatMessage.create(messageData);
  }
}

/**
 * Handles updating talents from species on actors to be a "species" talent rather than the default type
 * @returns {Promise<void>}
 */
async function migrateTo1_901() {
  for (const actor of game.actors) {
    for (const species of actor.items.filter(a => a.type === "species")) {
      for (const talent of Object.values(species.system.talents)) {
        await actor.items.find(i => i.name === talent.name)?.update({flags: {[SYSTEM_ID]: {fromSpecies: true}}});
      }
    }
  }
}

/**
 * Updates settings pointing to system compendiums to instead point to world-level compendiums
 * @returns {Promise<void>}
 */
async function migrateTo1_906() {
  const settings = ["specializationCompendiums", "signatureAbilityCompendiums", "forcePowerCompendiums", "talentCompendiums"];
  for (const key of settings) {
    const before = game.settings.get(SYSTEM_ID, key);
    const after = before.split(",").map(id => id.replace(`${SYSTEM_ID}.`, "world.")).join(",");
    if (after !== before) await game.settings.set(SYSTEM_ID, key, after);
  }
}

const purchaseEntry = /<b>(.*?)<\/b>: (.*?) <b>(.*?)<\/b>.*<b>(.*?)<\/b> \((.*?) available, (.*?) total/;
const grantEntry = /<b>(.*?)<\/b>: (\w*) granted <b>(.*?)<\/b>.*?: (.*?) \((.*?) available, (.*?) total/;

function convertXpEntry(entry) {
  if (typeof entry !== "string") return entry;
  const grant = entry.match(grantEntry);
  const match = grant ?? entry.match(purchaseEntry);
  if (!match) return entry;
  const [, date, verb, cost, description, available, total] = match;
  const action = grant ? verb.replace("GM", "granted").replace("Self", "adjusted") : verb.replace("spent", "purchased");
  return {action, xp: {cost, available, total}, date, description};
}

async function migrateLegacyXpHistory() {
  for (const actor of game.actors) {
    const log = actor.getFlag(SYSTEM_ID, "xpLog");
    if (!Array.isArray(log)) continue;
    const converted = log.map(convertXpEntry);
    if (converted.every((entry, index) => entry === log[index])) continue;
    const saved = await actor.setFlag(SYSTEM_ID, "xpLog", converted);
    if (!saved) throw new Error('XP history update cancelled for ' + actor.uuid);
  }
}

const statsFlag = "migration1907Stats";
const itemEffectsFlag = "migration1907Effects";

async function saveCheckpoint(document, key, value) {
  const saved = await document.setFlag(SYSTEM_ID, key, value);
  const stored = document.getFlag(SYSTEM_ID, key);
  // Foundry merges object flags. Check the phase just written even if the earlier snapshot remains.
  const confirmed = value === true ? stored === true : Object.entries(value).every(([field, entries]) =>
    JSON.stringify(stored?.[field]) === JSON.stringify(entries));
  if (!saved || !confirmed) throw new Error("Unconfirmed 1.907 checkpoint on " + document.uuid);
}

function statPaths(actor) {
  const paths = ["system.stats.wounds.max", "system.stats.soak.value", "system.stats.defence.melee",
    "system.stats.defence.ranged", "system.stats.encumbrance.max"];
  if (actor.type !== "rival") paths.push("system.stats.strain.max");
  for (const key of Object.keys(actor.system.characteristics)) paths.push("system.characteristics." + key + ".value");
  for (const key of Object.keys(actor.system.skills)) paths.push("system.skills." + key + ".rank");
  return paths;
}

function readStat(document, path) {
  const value = path.split(".").reduce((object, key) => object?.[key], document);
  return value == null ? undefined : Number(value);
}

function initialStats(actor, paths) {
  return paths.map(path => {
    const prepared = readStat(actor, path);
    const source = readStat(actor._source, path) ?? prepared;
    if (!Number.isFinite(prepared) || !Number.isFinite(source)) throw new Error("Invalid initial stat: " + path);
    return {path, prepared, source};
  });
}

function statTargets(actor, before) {
  return before.map(({path, prepared, source}) => {
    const added = readStat(actor, path) - prepared;
    const value = source - added;
    return {path, value: path === "system.stats.soak.value" ? Math.max(0, value) : value};
  });
}

function validateStatTargets(actor, targets, paths) {
  const allowed = new Set(paths);
  if (!Array.isArray(targets) || !targets.length || new Set(targets.map(row => row.path)).size !== targets.length
      || targets.some(({path, value}) => !allowed.has(path) || !Number.isFinite(value))) {
    throw new Error("Invalid 1.907 stat checkpoint on " + actor.uuid);
  }
}

async function applyStatTargets(actor, targets) {
  const pending = () => targets.filter(({path, value}) => readStat(actor._source, path) !== value);
  // Writing Brawn or Willpower may recalculate thresholds in Actor._preUpdate.
  // Write characteristics first, then compare the remaining fields to the saved targets.
  for (const characteristics of [true, false]) {
    const rows = pending().filter(({path}) => path.startsWith("system.characteristics.") === characteristics);
    if (!rows.length) continue;
    const update = Object.fromEntries(rows.map(({path, value}) => [path, value]));
    if (!await actor.update(update)) throw new Error("1.907 stat update cancelled for " + actor.uuid);
  }
  if (pending().length) throw new Error("Unconfirmed 1.907 stat update for " + actor.uuid);
}

async function migrateItemEffects(item) {
  if (item.getFlag(SYSTEM_ID, itemEffectsFlag) === true) return;
  const owned = Boolean(item.parent);
  const data = item.toJSON();
  data.data = data.system;
  if (owned) delete data.flags;
  await item._onCreateAEs({parent: owned, strictMigration: true}, owned);
  await ModifierHelpers.applyActiveEffectOnUpdate(item, data, {strictMigration: true});
  await saveCheckpoint(item, itemEffectsFlag, true);
}

async function convertItem(item, convert) {
  try {
    await convert(item);
  } catch (error) {
    ui.notifications.warn(game.i18n.format("SWFFG.UI.Root.ItemMigrationFailed", {name: item.name}));
    throw new Error("1.907 effect conversion failed for " + item.uuid, {cause: error});
  }
}

async function migrateActorEffects(actor) {
  const adjustsStats = ["character", "nemesis", "rival"].includes(actor.type);
  let progress = adjustsStats && actor.getFlag(SYSTEM_ID, statsFlag);
  if (progress === true) return;
  const paths = adjustsStats ? statPaths(actor) : [];
  if (adjustsStats && !progress) {
    // Capture source and prepared values before the first effect can change either of them.
    progress = {before: initialStats(actor, paths)};
    await saveCheckpoint(actor, statsFlag, progress);
  }
  for (const item of actor.items) await convertItem(item, migrateItemEffects);
  if (!adjustsStats) return;
  const targets = progress.targets ?? statTargets(actor, progress.before);
  validateStatTargets(actor, targets, paths);
  if (!progress.targets) {
    // Persist absolute targets before touching any actor stat. A retry never subtracts the delta twice.
    await saveCheckpoint(actor, statsFlag, {targets});
  }
  await applyStatTargets(actor, targets);
  await saveCheckpoint(actor, statsFlag, true);
}

async function migrateTo1907() {
  for (const actor of game.actors) await migrateActorEffects(actor);
  // Tree effects must be created after all ordinary item effects and stat adjustments.
  for (const actor of game.actors) {
    for (const item of actor.items) await convertItem(item, migrateLegacyTreeEffects);
  }
  for (const item of game.items) await convertItem(item, migrateItemEffects);
}
