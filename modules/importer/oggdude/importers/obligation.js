import { SYSTEM_ID } from "../../../system-id.mjs";
import ImportHelpers from "../../import-helpers.js";

export default class Obligation {
  static getMetaData() {
    return {
      displayName: 'Obligation',
      className: "Obligations",
      itemName: "obligation",
      localizationName: "SWFFG.ItemsObligations",
      fileNames: ["Obligations.xml", "Duty.xml", "Moralities.xml"],
      filesAreDir: false,
      phase: 2,
    };
  }

  static async Import(xml, zip) {
    try {
      const base = JXON.xmlToJs(xml);
      let baseKey;
      let secondaryKey;
      let motivationType = "unknown";
      if (Object.keys(base).includes("Obligations")) {
        baseKey = "Obligations";
        secondaryKey = "Obligation";
        motivationType = "obligation";
      } else if (Object.keys(base).includes("Duties")) {
        baseKey = "Duties";
        secondaryKey = "Duty";
        motivationType = "duty";
        await delay(100);
      } else if (Object.keys(base).includes("Moralities")) {
        baseKey = "Moralities";
        secondaryKey = "Morality";
        motivationType = "morality";
        await delay(200);
      }

      const items = ImportHelpers.xmlRecords(base[baseKey][secondaryKey]);
      if (items.length) {
        let totalCount = items.length;
        let currentCount = 0;
        let pack = await ImportHelpers.getCompendiumPack("Item", `oggdude.Obligations`);
        
        $(".import-progress.obligation").toggleClass("import-hidden");
        const typeMap = {
          "Strength": "Emotional Strength",
          "Weakness": "Emotional Weakness",
        };

        await ImportHelpers.asyncForEach(items, async (item) => {
          let data = ImportHelpers.prepareBaseObject(item, "obligation");

          item.Description = ImportHelpers.cleanDescription(item.Description);

          data.data = {
            type: motivationType,
            description: item.Description,
            magnitude: 0,
            subtype: Object.hasOwn(typeMap, item.Type) ? typeMap[item.Type] : "",
            metadata: {
              tags: [
                "obligation",
                secondaryKey,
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

          $(".obligation .import-progress-bar").width(
            `${Math.trunc((currentCount / totalCount) * 100)}%`
          ).html(
            `<span>${Math.trunc((currentCount / totalCount) * 100)}%</span>`
          );

        });


      }
    } catch (err) {
      ImportHelpers.reportImportError(`Error importing Obligations record : `, err);
    }
    
  }
}

const delay = (delayInMs) => {
  return new Promise(resolve => setTimeout(resolve, delayInMs));
};
