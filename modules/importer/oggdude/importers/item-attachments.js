import { SYSTEM_PATH } from "../../../system-id.mjs";
import ImportHelpers from "../../import-helpers.js";

export default class ItemAttachments {
  static getMetaData() {
    return {
      displayName: 'Item Attachments',
      className: "ItemAttachments",
      itemName: "itemattachment",
      localizationName: "SWFFG.Labels.ItemAttachments",
      fileNames: ["ItemAttachments.xml"],
      filesAreDir: false,
      phase: 3,
    };
  }

  static async Import(xml) {
    const base = JXON.xmlToJs(xml);
    const items = ImportHelpers.xmlRecords(base?.ItemAttachments?.ItemAttachment);
    if (items.length) {
      let totalCount = items.length;
      let currentCount = 0;
      const packMap = {
        "armor": await ImportHelpers.getCompendiumPack("Item", "oggdude.ArmorAttachments"),
        "weapon": await ImportHelpers.getCompendiumPack("Item", "oggdude.WeaponAttachments"),
        "all": await ImportHelpers.getCompendiumPack("Item", "oggdude.GenericAttachments"),
        "gear": await ImportHelpers.getCompendiumPack("Item", "oggdude.GenericAttachments"),
        "vehicle": await ImportHelpers.getCompendiumPack("Item", "oggdude.VehicleAttachments"),
        "mount": await ImportHelpers.getCompendiumPack("Item", "oggdude.VehicleAttachments"),
      };
      
      $(".import-progress.itemattachment").toggleClass("import-hidden");

      await ImportHelpers.asyncForEach(items, async (item) => {
        try {
          let data;
          if (Array.isArray(item.Type)) item.Type = item.Type[0];
          if (item.Type?.toLowerCase() === "vehicle") {
            data = ImportHelpers.prepareBaseObject(item, "shipattachment");
          } else {
            data = ImportHelpers.prepareBaseObject(item, "itemattachment");
          }

          item.Description = ImportHelpers.cleanDescription(item.Description);

          data.img = `/${SYSTEM_PATH}/images/mod-${item?.Type ? item.Type.toLowerCase() : "all"}.png`;
          data.data = {
            description: item.Description,
            attributes: {},
            price: {
              value: item.Price ? parseInt(item.Price, 10) : 0,
            },
            rarity: {
              value: item.Rarity ? parseInt(item.Rarity, 10) : 0,
            },
            hardpoints: {
              value: item.HP ? parseInt(item.HP, 10) : 0,
            },
            type: item.Type ? item.Type.toLowerCase() : "all",
            itemmodifier: [],
            metadata: {
              tags: [],
            },
          };

          if (item?.Type?.toLowerCase() === "vehicle") {
            data.data.metadata.tags.push("shipattachment");
          } else {
            data.data.metadata.tags.push("itemattachment");
          }

          const pack = Object.hasOwn(packMap, data.data.type) ? packMap[data.data.type] : packMap.all;

          // oggdude use "armor", but the internal mod type is "armour"
          if (data?.data?.type === "armor") data.data.type = "armour"

          data.data.description += ImportHelpers.getSources(item?.Sources ?? item?.Source);
          const mods = await ImportHelpers.processMods(item);
          if (mods) {
            if (mods?.baseMods?.attributes) data.data.attributes = mods.baseMods.attributes;
            if (mods?.baseMods?.itemattachment) data.data.itemattachment = mods.baseMods.itemattachment;
            if (mods?.baseMods?.description) data.data.description += `<h3>Base Mods</h3>${mods.baseMods.description}`;
            if (mods?.addedMods?.itemmodifier) data.data.itemmodifier = mods.addedMods.itemmodifier;
          }

          data.data.metadata.tags.push(...ImportHelpers.importTags(item.CategoryLimit?.Category, item.Type));

          await ImportHelpers.addImportItemToCompendium("Item", data, pack);
          currentCount += 1;

          $(".itemattachment .import-progress-bar")
            .width(`${Math.trunc((currentCount / totalCount) * 100)}%`)
            .html(`<span>${Math.trunc((currentCount / totalCount) * 100)}%</span>`);
        } catch (err) {
          ImportHelpers.reportImportError(`Error importing record : `, err);
        }
      });
    }
  }
}
