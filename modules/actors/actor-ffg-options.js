import { SYSTEM_ID } from "../system-id.mjs";
import SheetOptions from '../applications/sheet-options.js';

export default class ActorOptions extends SheetOptions {
  static sheetLabel = 'SWFFG.CharacterSheet';

  optionValue(name, fallback) {
    return name === 'enableEditMode' ? Boolean(this.data._manualEditMode) : super.optionValue(name, fallback);
  }

  setEditMode(enabled) {
    const active = Boolean(enabled);
    const changed = Boolean(this.data._manualEditMode) !== active;
    this.data._manualEditMode = active;
    if (this.options.enableEditMode) this.options.enableEditMode.value = active;
    if (changed) {
      for (const item of this.data.object.items) {
        if (item.type === 'specialization' && item.sheet.rendered) void item.sheet.render(false);
      }
    }
    return changed;
  }

  async toggleEditMode() {
    this.setEditMode(!this.data._manualEditMode);
    await this.data.render(false);
  }

  async save(changes) {
    const modeKey = `flags.${SYSTEM_ID}.config.enableEditMode`;
    const modeChanged = Object.hasOwn(changes, modeKey) && this.setEditMode(changes[modeKey]);
    delete changes[modeKey];
    delete changes[`flags.${SYSTEM_ID}.config.editModeActor`];
    const saved = await this.updateFlags(this.data.object, changes);
    // A document update refreshes its sheets. A local edit-mode change has no such event.
    if (!saved && modeChanged) await this.data.object.sheet.render(false);
  }
}
