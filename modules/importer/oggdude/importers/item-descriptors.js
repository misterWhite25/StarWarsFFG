import { SYSTEM_PATH } from "../../../system-id.mjs";
import ImportHelpers from "../../import-helpers.js";

export default class ItemDescriptors {
  static getMetaData() {
    return {
      displayName: 'Item Modifiers',
      className: "ItemModifiers",
      itemName: "itemmodifier",
      localizationName: "TYPES.Item.itemmodifier",
      fileNames: ["ItemDescriptors.xml"],
      filesAreDir: false,
      phase: 2,
    };
  }

  static async Import(xml) {
    const base = JXON.xmlToJs(xml);
    const items = ImportHelpers.xmlRecords(base.ItemDescriptors.ItemDescriptor);
    let totalCount = items.length;
    let currentCount = 0;
    
    $(".import-progress.itemmodifier").toggleClass("import-hidden");
    const packMap = {
      "armor": await ImportHelpers.getCompendiumPack("Item", "oggdude.ArmorMods"),
      "weapon": await ImportHelpers.getCompendiumPack("Item", "oggdude.WeaponMods"),
      "all": await ImportHelpers.getCompendiumPack("Item", "oggdude.GenericMods"),
      "gear": await ImportHelpers.getCompendiumPack("Item", "oggdude.GenericMods"),
      "vehicle": await ImportHelpers.getCompendiumPack("Item", "oggdude.VehicleMods"),
    };

    await ImportHelpers.asyncForEach(items, async (item) => {
      try {
        let data;
        if (Array.isArray(item.Type)) item.Type = item.Type[0];
        if (item?.Type?.toLowerCase() === "vehicle") {
          data = ImportHelpers.prepareBaseObject(item, "shipattachment");
        } else {
          data = ImportHelpers.prepareBaseObject(item, "itemmodifier");
        }

        item.Description = ImportHelpers.cleanDescription(item.Description?.length ? item.Description : item.ModDesc);

        data.img = `/${SYSTEM_PATH}/images/mod-${item.Type ? item.Type.toLowerCase() : "all"}.png`;
        data.data = {
          description: item.Description,
          attributes: {},
          type: item.Type ? item.Type.toLowerCase() : "all",
          rank: 1,
          metadata: {
            tags: [],
          },
        };

        if (item?.Type?.toLowerCase() === "vehicle") {
          data.data.metadata.tags.push("shipattachment");
        } else {
          data.data.metadata.tags.push("itemmodifier");
        }
        if (item?.Type) {
          data.data.metadata.tags.push(item.Type.toLowerCase());
        }

        const mods = await ImportHelpers.processMods(item);
        if (mods) {
          if (mods?.baseMods?.attributes) data.data.attributes = mods.baseMods.attributes;
        }

        const diceMods = await ImportHelpers.processDiceMods(item);
        if (diceMods) {
          data.data.attributes = foundry.utils.mergeObject(
            data.data.attributes,
            diceMods,
          );
        }

        const pack = Object.hasOwn(packMap, data.data.type) ? packMap[data.data.type] : packMap.all;
        await ImportHelpers.addImportItemToCompendium("Item", data, pack);

        currentCount += 1;

        $(".itemmodifier .import-progress-bar")
          .width(`${Math.trunc((currentCount / totalCount) * 100)}%`)
          .html(`<span>${Math.trunc((currentCount / totalCount) * 100)}%</span>`);
      } catch (err) {
        ImportHelpers.reportImportError(`Error importing record : `, err);
      }
    });
    
  }
}
