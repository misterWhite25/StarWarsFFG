import {applyDocumentBatch} from "../../helpers/document-batch.mjs";

const packsByType = {
  armor: ["world.oggdudearmor"],
  background: ["world.oggdudebackgrounds"],
  career: ["world.oggdudecareers"],
  forcepower: ["world.oggdudeforcepowers"],
  gear: ["world.oggdudegear"],
  itemmodifier: ["world.oggdudearmormods", "world.oggdudeweaponmods", "world.oggdudegenericmods", "world.oggdudevehiclemods"],
  itemattachment: ["world.oggdudearmorattachments", "world.oggdudeweaponattachments", "world.oggdudegenericattachments", "world.oggdudevehicleattachments"],
  motivation: ["world.oggdudemotivations"],
  obligation: ["world.oggdudeobligations"],
  signatureability: ["world.oggdudesignatureabilities"],
  skills: ["world.oggdudeskilldescriptions"],
  specialization: ["world.oggdudespecializations"],
  species: ["world.oggdudespecies"],
  talent: ["world.oggdudetalents"],
  vehicle: ["world.oggdudevehiclesplanetary", "world.oggdudevehiclesspace"],
  weapon: ["world.oggdudeweapons", "world.oggdudevehicleweapons"],
};

// Each source file must contain at least one record of the type its importer consumes.
const recordsByFile = {
  "Armor.xml": "Armors/Armor", "Classes.xml": "Classes/Class", "Attitudes.xml": "Attitudes/Attitude",
  "Hooks.xml": "Hooks/Hook", "Force Abilities.xml": "ForceAbilities/ForceAbility", "Gear.xml": "Gears/Gear",
  "ItemAttachments.xml": "ItemAttachments/ItemAttachment", "ItemDescriptors.xml": "ItemDescriptors/ItemDescriptor",
  "SpecificMotivations.xml": "SpecificMotivations/SpecificMotivation", "Obligations.xml": "Obligations/Obligation",
  "Duty.xml": "Duties/Duty", "Moralities.xml": "Moralities/Morality", "SigAbilityNodes.xml": "SigAbilityNodes/SigAbilityNode",
  "Skills.xml": "Skills/Skill", "Talents.xml": "Talents/Talent", "Weapons.xml": "Weapons/Weapon",
  Careers: "Career", "Force Powers": "ForcePower", SigAbilities: "SigAbility", Specializations: "Specialization",
  Species: "Species", Vehicles: "Vehicle",
};

export function validateReplacementXml(xml, source, filename = source) {
  const name = source.split("/").filter(Boolean).at(-1);
  const [rootName, recordName] = recordsByFile[name].split("/");
  const root = xml.documentElement;
  const records = recordName ? Array.from(root.children).filter(child => child.localName === recordName) : [root];
  if (root.localName !== rootName || !records.length || records.some(record => !record.querySelector(":scope > Key")?.textContent.trim())) {
    throw Error("Invalid OggDude records: " + filename);
  }
  return records.length;
}

// Import alongside the originals so dependent phases can use real Foundry Documents and UUIDs.
// Only the final batch retires the original IDs. A failed import can remove its own writes safely.
export class OggDudeReplacement {
  constructor(expected) {
    this.expected = expected;
    this.packs = new Map();
    this.careers = new Map();
    this.imageFolder = foundry.utils.randomID();
    for (const id of [...expected.keys()].flatMap(type => packsByType[type])) {
      const pack = game.packs.get(id);
      this.packs.set(id, {original: new Set(pack?.index.keys()), created: new Set(), locked: pack?.locked});
      CONFIG.temporary[id] = Object.create(null);
    }
  }

  owns(id) { return this.packs.has(id); }

  record(packId, id) { this.packs.get(packId).created.add(id); }

  updateCareer(id, ability, link) {
    if (!this.careers.has(id)) this.careers.set(id, {_id: id});
    this.careers.get(id)["system.signatureabilities." + ability] = link;
  }

  async commit() {
    for (const [type, count] of this.expected) {
      const imported = packsByType[type].reduce((total, id) => total + this.packs.get(id).created.size, 0);
      if (imported !== count) throw Error("Incomplete import: " + type);
    }
    const operations = [];
    if (this.careers.size) operations.push({
      action: "update", documentName: "Item", pack: "world.oggdudecareers", updates: [...this.careers.values()],
    });
    for (const [id, {original, created}] of this.packs) {
      const pack = game.packs.get(id);
      if (!created.size) continue;
      if (!pack || pack.index.size !== original.size + created.size
        || [...original, ...created].some(key => !pack.index.has(key))) {
        throw Error("Compendium changed during import: " + id);
      }
      if (!original.size) continue;
      operations.push({action: "delete", pack: id, documentName: pack.documentName, ids: [...original]});
    }
    if (!operations.length) return;
    this.commitRequested = true;
    const expected = operations.map(op => (op.ids ?? op.updates).length);
    const results = await applyDocumentBatch(operations, () => "Compendium replacement was refused");
    if (expected.some((count, i) => results[i]?.length !== count)) throw Error("Compendium replacement was not confirmed");
  }

  async discard() {
    // Foundry may execute only part of a write batch if the server fails. Once retirement
    // starts, preserve the replacements as well as any remaining originals and links.
    if (this.commitRequested) return;
    const operations = [];
    for (const [id, {created}] of this.packs) {
      const pack = game.packs.get(id);
      if (!pack || !created.size) continue;
      operations.push({action: "delete", pack: id, documentName: pack.documentName, ids: [...created]});
    }
    if (operations.length) await applyDocumentBatch(operations, () => "Compendium cleanup was refused");
  }

  async restoreLocks() {
    for (const [id, {locked}] of this.packs) {
      const pack = game.packs.get(id);
      if (locked && pack && !pack.locked) {
        try {
          await pack.configure({locked: true});
        } catch (error) {
          CONFIG.logger.error("Could not restore the compendium lock: " + id, error);
        }
      }
    }
  }
}
