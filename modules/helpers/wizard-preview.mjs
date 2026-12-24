import { SYSTEM_ID } from "../system-id.mjs";
const pending = new Map();

// The active GM serializes preview creation and cleanup for each open wizard.
export function updateWizardPreview(player, sessionId, removeOnly = false, {final = false} = {}) {
  const key = `${player.id}:${sessionId}`;
  const previous = pending.get(key) ?? Promise.resolve();
  const next = previous.catch(() => {}).then(async () => {
    const previews = game.actors.filter(actor =>
      actor.getFlag(SYSTEM_ID, "wizardPreviewOwner") === player.id &&
      actor.getFlag(SYSTEM_ID, "wizardId") === sessionId);
    for (const preview of previews) await preview.delete();
    if (removeOnly) return;
    return Actor.create({
      name: final ? game.i18n.format("SWFFG.UI.Actor.WizardNewCharacter", {name: player.name}) : `temp actor - ${player.name}`,
      type: "character",
      flags: {[SYSTEM_ID]: {wizardPreviewOwner: player.id, wizardId: sessionId, speciesWizardManaged: true}},
      ownership: {[player.id]: foundry.CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER},
    }, {renderSheet: false});
  });
  pending.set(key, next);
  return next.finally(() => {
    if (pending.get(key) === next) pending.delete(key);
  });
}
