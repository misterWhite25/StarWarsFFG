import { SYSTEM_ID, SYSTEM_PATH } from "../../../system-id.mjs";
import ImportHelpers from "../../import-helpers.js";

export default class Weapons {
  static getMetaData() {
    return {
      displayName: 'Weapons',
      className: "Weapon",
      itemName: "weapon",
      localizationName: "SWFFG.ItemsWeapons",
      fileNames: ["/Weapons.xml"],
      filesAreDir: false,
      phase: 3,
    };
  }

  static async Import(xml, zip) {
    try {
      const base = JXON.xmlToJs(xml);
      const items = ImportHelpers.xmlRecords(base?.Weapons?.Weapon);
      if (items.length) {
        let totalCount = items.length;
        let currentCount = 0;
        let packs = {
          weapon: await ImportHelpers.getCompendiumPack("Item", `oggdude.Weapons`),
          shipweapon: await ImportHelpers.getCompendiumPack("Item", `oggdude.VehicleWeapons`),
        };
        
        $(".import-progress.weapon").toggleClass("import-hidden");

        await ImportHelpers.asyncForEach(items, async (item) => {
          try {
            const itemType = item.Type === "Vehicle" ? "shipweapon" : "weapon";
            let pack = packs[itemType];

            item.Description = ImportHelpers.cleanDescription(item.Description);

            let data = ImportHelpers.prepareBaseObject(item, itemType);
            data.data = {
              attributes: {},
              description: item.Description,
              encumbrance: {
                value: item.Encumbrance ? parseInt(item.Encumbrance, 10) : 0,
                adjusted: item.Encumbrance ? parseInt(item.Encumbrance, 10) : 0,
              },
              price: {
                value: item.Price ? parseInt(item.Price, 10) : 0,
              },
              rarity: {
                value: item.Rarity ? parseInt(item.Rarity, 10) : 0,
                isrestricted: item.Restricted === "true" ? true : false,
              },
              damage: {
                value: parseInt(!item?.Damage ? item.DamageAdd : item.Damage, 10),
              },
              crit: {
                value: item.Crit ? parseInt(item.Crit, 10) : 0,
              },
              skill: {
                value: CONFIG.temporary.skills[item.SkillKey],
              },
              range: {
                value: item?.RangeValue ? item.RangeValue.replace("wr", "") : "",
              },
              hardpoints: {
                value: item.HP ? parseInt(item.HP, 10) : 0,
              },
              itemmodifier: [],
              itemattachment: [],
              metadata: {
                tags: [
                  itemType,
                ],
                sources: ImportHelpers.getSourcesAsArray(item?.Sources ?? item?.Source),
              },
            };
            //data.data.description += ImportHelpers.getSources(item?.Sources ?? item?.Source);

            data.data.skill.useBrawn = ["Melee", "Brawl", "Lightsaber"].some((element) => data.data.skill.value.includes(element)) && (!item.Damage || item.Damage === "0");

            //New setting to be able to use a characteristic as base damage for any weapon.
            if (data.data.skill.useBrawn) {
              data.data.characteristic = foundry.utils.mergeObject(data.data.characteristic ? data.data.characteristic : {}, { value: "Brawn"});
            } else {
              data.data.characteristic = foundry.utils.mergeObject(data.data.characteristic ? data.data.characteristic : {}, { value: ""});
            }

            const mods = await ImportHelpers.processMods(item);
            if (mods) {
              if (mods.baseMods) {
                data.data.attributes = mods.baseMods.attributes;
                data.data.itemmodifier = data.data.itemmodifier.concat(mods.baseMods.itemmodifier);
                data.data.itemattachment = mods.baseMods.itemattachment;
              }
              if (mods.qualities) {
                data.data.itemmodifier = data.data.itemmodifier.concat(mods.qualities.itemmodifier);
              }
            }

            if (item?.DamageAdd && parseInt(item.DamageAdd, 10) > 0 && data.type === "weapon") {
              data.data.attributes[foundry.utils.randomID()] = {
                isCheckbox: false,
                mod: "damage",
                modtype: "Weapon Stat",
                value: parseInt(item.DamageAdd, 10),
              };
            }

            data.data.metadata.tags.push(...ImportHelpers.importTags(item.Categories?.Category, item.Type));

            let imgPath = await ImportHelpers.getImageFilename(zip, "Equipment", "Weapon", data.flags[SYSTEM_ID].ffgimportid);
            if (imgPath) {
              data.img = await ImportHelpers.importImage(imgPath.name, zip, pack);
            } else {
              data.img = `${SYSTEM_PATH}/images/defaults/items/weapon.png`;
            }
            await ImportHelpers.addImportItemToCompendium("Item", data, pack);

            currentCount += 1;

            $(".weapon .import-progress-bar")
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
