import { SYSTEM_ID } from "../system-id.mjs";
const rollTokens = {advantage: "[AD]", success: "[SU]", threat: "[TH]", failure: "[FA]", upgrade: "[PR]",
  triumph: "[TR]", despair: "[DE]", light: "[LI]", dark: "[DA]"};
const initiativeTokens = {advantage: "[AD]", success: "[SU]", threat: "[TH]", failure: "[FA]", upgrade: "[PR]", force: "[FO]"};
const symbolHTML = new Map();
let symbolLanguage;
let diceEnricher;

// Enrich only the symbols used by this dialog. Concurrent windows share the same pending reads.
export async function dialogDiceSymbols({initiative = false} = {}) {
  if (symbolLanguage !== game.i18n.lang) {
    symbolHTML.clear();
    symbolLanguage = game.i18n.lang;
  }
  const tokens = initiative ? initiativeTokens : rollTokens;
  const entries = await Promise.all(Object.entries(tokens).map(async ([name, token]) => {
    let html = symbolHTML.get(token);
    if (!html) {
      html = foundry.applications.ux.TextEditor.enrichHTML(token).catch(error => {
        if (symbolHTML.get(token) === html) symbolHTML.delete(token);
        throw error;
      });
      symbolHTML.set(token, html);
    }
    return [name, await html];
  }));
  return Object.fromEntries(entries);
}

// Colon tags and bracket tags come from different source formats. Keep their aliases distinct.
export function register_dice_enricher() {
  symbolHTML.clear();
  const theme = game.settings.get(SYSTEM_ID, "dicetheme");
  const glyphs = new Map();
  function define(css, glyph, colon, bracket = [], font = theme) {
    for (const tag of colon) glyphs.set(":" + tag + ":", {css, glyph, font});
    for (const tag of bracket) glyphs.set("[" + tag + "]", {css, glyph, font});
  }

  define("ability", "d", ["ability"], ["ab", "ability"], "starwars");
  define("boost", "b", ["boost"], ["bo", "boost"], "starwars");
  define("challenge", "c", ["challenge"], ["ch", "challenge"], "starwars");
  define("difficulty", "d", ["difficulty"], ["di", "difficulty"], "starwars");
  define("proficiency", "c", ["proficiency"], ["pr", "proficiency"], "starwars");
  define("setback", "b", ["setback"], ["se", "setback"], "starwars");
  define("advantage", "a", ["advantage"], ["ad", "advantage"]);
  define("dark", "z", ["darkside"], ["da", "dark"]);
  define("despair", theme === "starwars" ? "y" : "d", ["despair"], ["de", "despair"]);
  define("failure", "f", ["failure"], ["fa", "failure"]);
  define("force", "C", ["force"], ["fo", "force"]);
  define("forcepoint", "Y", ["forcepip"], ["fp", "forcepoint"]);
  define("light", "Z", ["lightside"], ["li", "light"]);
  define("success", "s", ["success"], ["su", "success"]);
  define("threat", theme === "starwars" ? "t" : "h", ["threat"], ["th", "threat"]);
  define("triumph", theme === "starwars" ? "x" : "t", ["triumph"], ["tr", "triumph"]);
  define("difficulty", "d", ["easy"]);
  define("difficulty", "di", ["average"]);
  define("difficulty", "ddd", ["hard"]);
  define("difficulty", "dddd", ["daunting"]);
  define("difficulty", "ddddd", ["formidable"]);
  define("challenge", "c", ["easy-1"]);
  define("remsetback", "z", [], ["re", "restricted"]);
  define("adddifficulty", "d", [], ["dd", "adddifficulty"]);
  define("updifficulty", "d", [], ["ud", "updifficulty"]);
  define("cancelthreat", "t", [], ["ct", "cancelthreat"]);

  // Foundry traverses the text nodes for each registered pattern.
  const tokens = [...glyphs.keys()].map(tag => tag.replace(/[[\]]/g, "\\$&"));
  diceEnricher = {
    pattern: new RegExp(tokens.join("|"), "gi"),
    enricher: ([token]) => {
      const {css, glyph, font} = glyphs.get(token.toLowerCase());
      const element = document.createElement("span");
      element.classList.add("dietype", font, css);
      element.textContent = glyph;
      return element;
    }
  };
  CONFIG.TextEditor.enrichers.push(diceEnricher);
}

// Synchronous previews only expand dice, never links, rolls or arbitrary HTML.
export function renderDiceTokens(escapedText) {
  if (!diceEnricher) return escapedText;
  return escapedText.replace(diceEnricher.pattern, token => diceEnricher.enricher([token]).outerHTML);
}

export function register_oggdude_tag_enricher() {
  CONFIG.TextEditor.enrichers.push({
    pattern: /(\[B\])(((?!\[b\]).)*)(\[b\])/gm,
    enricher: async (match) => {
        let element = document.createElement("span");
        element.classList.add("bold");
        element.textContent = match[2];
        return element;
      }
  });
  CONFIG.TextEditor.enrichers.push({
    pattern: /(\[P\](?![p]))/gm,
    enricher: async (_match) => {
        let element = document.createElement("br");
        return element;
      }
  });
  CONFIG.TextEditor.enrichers.push({
    pattern: /\[BR\]/g,
    enricher: async (_match) => {
        let element = document.createElement("br");
        return element;
      }
  });
  CONFIG.TextEditor.enrichers.push({
    pattern: /(\[I\])(((?!\[i\]).)*)\[i\]/gm,
    enricher: async (match) => {
        let element = document.createElement("span");
        element.classList.add("italic");
        element.textContent = match[2];
        return element;
      }
  });
  CONFIG.TextEditor.enrichers.push({
    pattern: /(\[H1\])(((?!\[h1\]).)*)\[h1\]/gm,
    enricher: async (match) => {
        let element = document.createElement("h1");
        element.textContent = match[2];
        return element;
      }
  });
  CONFIG.TextEditor.enrichers.push({
    pattern: /(\[H2\])(((?!\[h2\]).)*)\[h2\]/gm,
    enricher: async (match) => {
        let element = document.createElement("h2");
        element.textContent = match[2];
        return element;
      }
  });
  CONFIG.TextEditor.enrichers.push({
    pattern: /(\[H3\])(((?!\[h3\]).)*)\[h3\]/gm,
    enricher: async (match) => {
      let element = document.createElement("h3");
      element.textContent = match[2];
      return element;
    }
  });
  CONFIG.TextEditor.enrichers.push({
    pattern: /(\[H4\])(((?!\[h4\]).)*)\[h4\]/gim,
    enricher: async (match) => {
        let element = document.createElement("h3"); // h4 doesn't exist
        element.textContent = match[2];
        return element;
      }
  });
  CONFIG.TextEditor.enrichers.push({
    pattern: /\[h3\]/gm,
    enricher: async (_match) => {
      let element = document.createElement("hr");
      return element;
    }
  });
}

export function register_roll_tag_enricher() {
  CONFIG.TextEditor.enrichers.push({
    pattern: /(\[ROLL\])(.[^[]*)\[\/ROLL\]/gim,
    enricher: async (match) => {
        let element = document.createElement("span");
        const skill = match[2].trim().split(',')[0];
        const difficulty_num = match[2].trim().split(',')[1];
        element.classList.add("rollable");
        element.classList.add("rollSkillDirect");
        element.setAttribute("data-skill", skill);
        element.setAttribute("data-difficulty", difficulty_num);
        const inner_element = document.createElement("strong");
        let difficulty_code = "";
        for (let i = 0; i < difficulty_num; i++) {
            difficulty_code += "[DI]";
        }
        let difficulty_string = "";
        switch (difficulty_num) {
          case "0":
            difficulty_string = "Simple";
            break;
          case "1":
            difficulty_string = "Easy";
            break;
          case "2":
            difficulty_string = "Average";
            break;
          case "3":
            difficulty_string = "Hard";
            break;
          case "4":
            difficulty_string = "Daunting";
            break;
          case "5":
            difficulty_string = "Formidable";
            break;
        }
        inner_element.append(`${difficulty_string} (${difficulty_code}) ${skill}`);
        element.append(inner_element);

        return element;
      }
  });
}
