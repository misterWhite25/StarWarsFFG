import { SYSTEM_ID } from "../../../system-id.mjs";
import ImportHelpers from "../../import-helpers.js";

export default class Motivations {
  static getMetaData() {
    return {
      displayName: 'Motivations',
      className: "Motivations",
      itemName: "motivation",
      localizationName: "SWFFG.ItemsMotivations",
      fileNames: ["SpecificMotivations.xml"],
      filesAreDir: false,
      phase: 2,
    };
  }

  static async Import(xml, zip) {
    try {
      const base = JXON.xmlToJs(xml);
      const baseKey = "SpecificMotivations";
      const secondaryKey = "SpecificMotivation";

      const items = ImportHelpers.xmlRecords(base[baseKey][secondaryKey]);
      if (items.length) {
        let totalCount = items.length;
        let currentCount = 0;
        let pack = await ImportHelpers.getCompendiumPack("Item", `oggdude.Motivations`);
        
        $(".import-progress.motivation").toggleClass("import-hidden");

        await ImportHelpers.asyncForEach(items, async (item) => {
          let data = ImportHelpers.prepareBaseObject(item, "motivation");

          item.Description = ImportHelpers.cleanDescription(item.Description);

          data.data = {
            type: CONFIG.FFG.characterCreator.motivationTypes[item.Motivation].value,
            description: item.Description,
            metadata: {
              tags: [
                "motivation",
              ],
              sources: ImportHelpers.getSourcesAsArray(item?.Sources ?? item?.Source),
            },
          };

          let imgPath = await ImportHelpers.getImageFilename(zip, "Talent", "", data.flags[SYSTEM_ID].ffgimportid);
          if (imgPath) {
            data.img = await ImportHelpers.importImage(imgPath.name, zip, pack);
          } else {
            data.img = "icons/svg/book.svg";
          }

          await ImportHelpers.addImportItemToCompendium("Item", data, pack);

          currentCount += 1;

          $(".motivation .import-progress-bar").width(
            `${Math.trunc((currentCount / totalCount) * 100)}%`
          ).html(
            `<span>${Math.trunc((currentCount / totalCount) * 100)}%</span>`
          );

        });


      }
    } catch (err) {
      ImportHelpers.reportImportError(`Error importing Motivations record : `, err);
    }
    
  }
}
