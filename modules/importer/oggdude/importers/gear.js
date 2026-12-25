import { SYSTEM_ID, SYSTEM_PATH } from "../../../system-id.mjs";
import ImportHelpers from "../../import-helpers.js";

export default class Gear {
  static getMetaData() {
    return {
      displayName: 'Gear',
      className: "Gear",
      itemName: "gear",
      localizationName: "TYPES.Item.gear",
      fileNames: ["Gear.xml"],
      filesAreDir: false,
      phase: 3,
    };
  }

  static async Import(xml, zip) {
    try {
      const base = JXON.xmlToJs(xml);
      const items = ImportHelpers.xmlRecords(base?.Gears?.Gear);
      if (items.length) {
        let totalCount = items.length;
        let currentCount = 0;
        let pack = await ImportHelpers.getCompendiumPack("Item", `oggdude.Gear`);
        
        $(".import-progress.gear").toggleClass("import-hidden");

        await ImportHelpers.asyncForEach(items, async (item) => {
          try {
            let data = ImportHelpers.prepareBaseObject(item, "gear");

            item.Description = ImportHelpers.cleanDescription(item.Description);

            data.data = {
              attributes: {},
              description: item.Description,
              encumbrance: {
                value: item.Encumbrance ? parseInt(item.Encumbrance, 10) : 0,
              },
              price: {
                value: item.Price ? parseInt(item.Price, 10) : 0,
              },
              rarity: {
                value: item.Rarity ? parseInt(item.Rarity, 10) : 0,
                isrestricted: item.Restricted === "true" ? true : false,
              },
              itemmodifier: [],
              itemattachment: [],
              metadata: {
                tags: [
                  "gear",
                ],
                sources: ImportHelpers.getSourcesAsArray(item?.Sources ?? item?.Source),
              },
            };

            //data.data.description += ImportHelpers.getSources(item?.Sources ?? item?.Source);
            const mods = await ImportHelpers.processMods(item);
            if (mods) {
              if (mods.baseMods) {
                data.data.attributes = mods.baseMods.attributes;
                data.data.itemmodifier = data.data.itemmodifier.concat(mods.baseMods.itemmodifier);
                data.data.itemattachment = mods.baseMods.itemattachment;
                data.data.description += `<br><br><h3>${game.i18n.localize("SWFFG.TabBaseModifiers")}</h3>` + mods.baseMods.description;
              }
            }

            data.data.metadata.tags.push(...ImportHelpers.importTags(item.Categories?.Category, item.Type));

            let imgPath = await ImportHelpers.getImageFilename(zip, "Equipment", "Gear", data.flags[SYSTEM_ID].ffgimportid);
            if (imgPath) {
              data.img = await ImportHelpers.importImage(imgPath.name, zip, pack);
            } else {
              data.img = `${SYSTEM_PATH}/images/defaults/items/gear.png`;
            }

            await ImportHelpers.addImportItemToCompendium("Item", data, pack);

            currentCount += 1;

            $(".gear .import-progress-bar")
              .width(`${Math.trunc((currentCount / totalCount) * 100)}%`)
              .html(`<span>${Math.trunc((currentCount / totalCount) * 100)}%</span>`);
          } catch (err) {
            ImportHelpers.reportImportError(`Error importing record : `, err);
          }
        });
      }
    } catch (err) {
      ImportHelpers.reportImportError(`Error importing record : `, err);
    }
  }
}
