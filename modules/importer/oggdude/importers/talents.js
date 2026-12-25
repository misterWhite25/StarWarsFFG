import { SYSTEM_ID } from "../../../system-id.mjs";
import ImportHelpers from "../../import-helpers.js";

export default class Talents {
  static getMetaData() {
    return {
      displayName: 'Talents',
      className: "Talent",
      itemName: "talent",
      localizationName: "TYPES.Item.talent",
      fileNames: ["/Talents.xml"],
      filesAreDir: false,
      phase: 3,
    };
  }

  static async Import(xml, zip) {
    try {
      const base = JXON.xmlToJs(xml);
      const items = ImportHelpers.xmlRecords(base?.Talents?.Talent);
      if (items.length) {
        let totalCount = items.length;
        let currentCount = 0;
        let pack = await ImportHelpers.getCompendiumPack("Item", `oggdude.Talents`);
        
        $(".import-progress.talent").toggleClass("import-hidden");

        await ImportHelpers.asyncForEach(items, async (item) => {
          try {
            let data = ImportHelpers.prepareBaseObject(item, "talent");

            let activation = "Passive";
            let activationLabel = "SWFFG.TalentActivationsPassive";

            switch (item.ActivationValue) {
              case "taManeuver":
                activation = "Active (Maneuver)";
                activationLabel = "SWFFG.TalentActivationsActiveManeuver";
                break;
              case "taAction":
                activation = "Active (Action)";
                activationLabel = "SWFFG.TalentActivationsActiveAction";
                break;
              case "taIncidental":
                activation = "Active (Incidental)";
                activationLabel = "SWFFG.TalentActivationsActiveIncidental";
                break;
              case "taIncidentalOOT":
                activation = "Active (Incidental, Out of Turn)";
                activationLabel = "SWFFG.TalentActivationsActiveIncidentalOutofTurn";
                break;
              default:
                activation = "Passive";
                activationLabel = "SWFFG.TalentActivationsPassive";
            }

            item.Description = ImportHelpers.cleanDescription(item.Description);

            data.data = {
              attributes: {},
              description: item.Description,
              longDesc: "",
              ranks: {
                ranked: item.Ranked === "true" ? true : false,
              },
              activation: {
                value: activation,
                label: activationLabel,
              },
              isForceTalent: item.ForceTalent === "true" ? true : false,
              isConflictTalent: item?.Conflict ? true : false,
              metadata: {
                tags: [
                  "talent",
                ],
                sources: ImportHelpers.getSourcesAsArray(item?.Sources ?? item?.Source),
              },
            };

            //data.data.description += ImportHelpers.getSources(item?.Sources ?? item?.Source);
            data.data.attributes = foundry.utils.mergeObject(data.data.attributes, await ImportHelpers.processStatMod(item?.Attributes));
            data.data.attributes = foundry.utils.mergeObject(data.data.attributes, await ImportHelpers.processCareerSkills(item?.ChooseCareerSkills?.NewSkills));
            if (item?.DieModifiers) {
              const dieModifiers = await ImportHelpers.processDieMod(item.DieModifiers);
              data.data.attributes = foundry.utils.mergeObject(data.data.attributes, dieModifiers.attributes);
            }

            data.data.metadata.tags.push(...ImportHelpers.importTags(item.Categories?.Category, item.Type));

            let imgPath = await ImportHelpers.getImageFilename(zip, "Talent", "", data.flags[SYSTEM_ID].ffgimportid);
            if (imgPath) {
              data.img = await ImportHelpers.importImage(imgPath.name, zip, pack);
            }

            await ImportHelpers.addImportItemToCompendium("Item", data, pack);

            currentCount += 1;

            $(".talent .import-progress-bar")
              .width(`${Math.trunc((currentCount / totalCount) * 100)}%`)
              .html(`<span>${Math.trunc((currentCount / totalCount) * 100)}%</span>`);
          } catch (err) {
            ImportHelpers.reportImportError(`Error importing record : `, err);
          }
        });
      } else {
        CONFIG.logger.warn("Unable to find any talents!");
      }
    } catch (err) {
      ImportHelpers.reportImportError(`Error importing record : `, err);
    }
    
  }
}
