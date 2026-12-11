import {compendiumIndexLoader, packMayContain} from '../helpers/compendium-index-loader.mjs';
const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

export const SWFFG_COMPENDIUM_BROWSER_TABS = [
  { id: "weapons", img: "systems/starwarsffg/images/defaults/items/weapon.png", label: "SWFFG.CompendiumBrowser.Tabs.Weapons", documentClass: "Item", types: ["weapon", "shipweapon"] },
  { id: "armour", img: "systems/starwarsffg/images/defaults/items/armor.png", label: "SWFFG.ItemsArmor", documentClass: "Item", types: ["armour"] },
  { id: "gear", img: "systems/starwarsffg/images/defaults/items/gear.png", label: "SWFFG.CompendiumBrowser.Tabs.Gear", documentClass: "Item", types: ["gear"] },
  { id: "attachments", img: "systems/starwarsffg/images/defaults/items/attachment.png", label: "SWFFG.CompendiumBrowser.Tabs.Attachments", documentClass: "Item", types: ["itemattachment", "shipattachment"] },
  { id: "mods", img: "systems/starwarsffg/images/defaults/items/itemmodifier.png", label: "SWFFG.CompendiumBrowser.Tabs.Mods", documentClass: "Item", types: ["itemmodifier"] },
  { id: "talents", icon: "fas fa-star", label: "SWFFG.CompendiumBrowser.Tabs.Talents", documentClass: "Item", types: ["talent"] },
  { id: "specializations", icon: "fas fa-code-branch", label: "SWFFG.CompendiumBrowser.Tabs.Specializations", documentClass: "Item", types: ["specialization"] },
  { id: "species", img: "systems/starwarsffg/images/defaults/actors/character.png", label: "SWFFG.CompendiumBrowser.Tabs.Species", documentClass: "Item", types: ["species"] },
  { id: "careers", icon: "fas fa-briefcase", label: "SWFFG.CompendiumBrowser.Tabs.Careers", documentClass: "Item", types: ["career"] },
  { id: "forcepowers", icon: "fas fa-wand-sparkles", label: "SWFFG.CompendiumBrowser.Tabs.ForcePowers", documentClass: "Item", types: ["forcepower"] },
  { id: "signatureabilities", icon: "fas fa-medal", label: "SWFFG.CompendiumBrowser.Tabs.SignatureAbilities", documentClass: "Item", types: ["signatureability"] },
  { id: "vehicles", img: "systems/starwarsffg/images/defaults/actors/vehicle.png", label: "SWFFG.CompendiumBrowser.Tabs.Vehicles", documentClass: "Actor", types: ["vehicle"] },
  { id: "adversaries", img: "systems/starwarsffg/images/defaults/actors/nemesis.png", label: "SWFFG.CompendiumBrowser.Tabs.Adversaries", documentClass: "Actor", types: ["minion", "rival", "nemesis"] },
  { id: "other", icon: "fas fa-ellipsis", label: "SWFFG.CompendiumBrowser.Tabs.Other", documentClass: "Item", types: ["ability", "background", "obligation", "motivation", "criticaldamage", "criticalinjury", "homesteadupgrade"] },
];

const EQUIPMENT_TABS = new Set(['weapons', 'armour', 'gear', 'attachments', 'mods']);
const ALL_EQUIPMENT = {
  id: 'equipment-all', icon: 'fas fa-toolbox', label: 'SWFFG.CompendiumBrowser.Gallery.AllEquipment', documentClass: 'Item',
  types: SWFFG_COMPENDIUM_BROWSER_TABS.filter(tab => EQUIPMENT_TABS.has(tab.id)).flatMap(tab => tab.types),
};
const EQUIPMENT_PACK = 'swffg-compendium-bilingual-steelers-equipment.en-items';
const ENTRIES_TEMPLATE = "systems/starwarsffg/templates/compendium/browser-entries.html";
const PAGE_SIZE = 50;
const SEARCH_DEBOUNCE_MS = 200;

const IGNORED_TAG_HINTS = new Set(["weapon", "shipweapon", "armour", "armor", "gear", "talent"]);

export default class CompendiumBrowser extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: "swffg-compendium-browser",
    classes: ["starwarsffg", "compendium-browser"],
    tag: "form",
    window: {
      title: "SWFFG.CompendiumBrowser.Title",
      icon: "fas fa-book-open-reader",
      minimizable: true,
      resizable: true,
      contentClasses: ["standard-form"],
    },
    position: { width: 900, height: 720 },
    form: { submitOnChange: false, closeOnSubmit: false },
    actions: {
      changeTab: CompendiumBrowser._onChangeTab,
      toggleTag: CompendiumBrowser._onToggleTag,
      clearTags: CompendiumBrowser._onClearTags,
      openEntry: CompendiumBrowser._onOpenEntry,
      toggleGallery: CompendiumBrowser._onToggleGallery,
      stepGallery: CompendiumBrowser._onStepGallery,
      clearSearch: CompendiumBrowser._onClearSearch,
    },
  };

  static PARTS = {
    tabs: { template: "systems/starwarsffg/templates/compendium/browser-tabs.html" },
    sidebar: { template: "systems/starwarsffg/templates/compendium/browser-sidebar.html" },
    results: { template: "systems/starwarsffg/templates/compendium/browser-results.html", templates: [ENTRIES_TEMPLATE], scrollable: [""] },
  };

  constructor({equipmentPack, ...options} = {}) {
    super(options);
    this._equipmentPack = equipmentPack;
    this._galleryMode = Boolean(equipmentPack);
    this._galleryIndex = 0;
    this._activeTab = equipmentPack ? ALL_EQUIPMENT.id : SWFFG_COMPENDIUM_BROWSER_TABS[0].id;
    this._search = "";
    this._selectedTags = new Set();
    this._availableTags = [];
    this._fullIndex = [];
    this._filtered = [];
    this._renderedCount = 0;
    this._loading = true;
    this._searchDebounce = null;
    this._indexVersion=0;this._browserClosed=false;
  }

  get tabs() {
    return this._equipmentPack ? [ALL_EQUIPMENT, ...SWFFG_COMPENDIUM_BROWSER_TABS.filter(tab => EQUIPMENT_TABS.has(tab.id))]
      : SWFFG_COMPENDIUM_BROWSER_TABS;
  }

  get currentTabDef() {
    return this.tabs.find(tab => tab.id === this._activeTab);
  }

  static addEquipmentGalleryControl(app, html) {
    const pack = app.collection;
    const root = html?.querySelector ? html : html?.[0];
    const header = root?.querySelector('.directory-header');
    if (!pack?.visible || pack.collection !== EQUIPMENT_PACK || !header || header.querySelector('.cb-open-equipment-gallery')) return;
    const button = root.ownerDocument.createElement('button');
    button.type = 'button';
    button.className = 'cb-open-equipment-gallery';
    button.textContent = game.i18n.localize('SWFFG.CompendiumBrowser.Gallery.Show');
    button.addEventListener('click', () => {
      const open = foundry.applications.instances.get('swffg-equipment-gallery');
      const gallery = open ?? new CompendiumBrowser({id: 'swffg-equipment-gallery', equipmentPack: pack.collection});
      void gallery.render({force: true});
    });
    header.append(button);
  }

  get galleryAvailable() {
    return this._activeTab === ALL_EQUIPMENT.id || EQUIPMENT_TABS.has(this._activeTab);
  }

  get galleryActive() {
    return this._galleryMode && this.galleryAvailable;
  }

  get galleryEntries() {
    return this._galleryEntries ??= this._filtered.filter(entry => entry.img);
  }

  async _prepareContext() {
    return {loading: this._loading, totalCount: this._filtered.length};
  }

  async _preparePartContext(partId, context, options) {
    const part = await super._preparePartContext(partId, context, options);
    if (partId === "tabs") {
      return {...part, tabs: this.tabs.map(tab => ({
        ...tab, label: game.i18n.localize(tab.label), active: tab.id === this._activeTab,
      }))};
    }
    if (partId === "sidebar") {
      return {...part, search: this._search, selectedCount: this._selectedTags.size,
        hasTagsFilter: this._availableTags.length > 0,
        availableTags: this._availableTags.map(tag => ({tag, selected: this._selectedTags.has(tag)})),
      };
    }
    if (partId !== "results") return part;
    const results = {...part, galleryAvailable: this.galleryAvailable, galleryActive: this.galleryActive,
      empty: !this._loading && this._filtered.length === 0};
    if (this.galleryActive) {
      const entries = this.galleryEntries;
      return {...results, galleryEntry: entries[this._galleryIndex], galleryCount: entries.length,
        galleryPosition: this._galleryIndex + 1};
    }
    return {...results, results: this._filtered.slice(0, this._renderedCount),
      hasMore: this._renderedCount < this._filtered.length};
  }

  async _preRender(context, options) {
    if (options.isFirstRender || options.changedTab) {
      if (options.isFirstRender) this._browserClosed = false;
      this._loading = true;
      this._tabRequest = this._loadTab();
      context.tabRequest = this._tabRequest;
    }
    await super._preRender(context, options);
    // Warm indexes can populate the first paint while Foundry loads the templates.
    context.loading = this._loading;
    context.totalCount = this._filtered.length;
  }

  _onRender(context, options) {
    super._onRender(context, options);
    if (!context.loading || !(options.isFirstRender || options.changedTab)) return;
    const request = context.tabRequest;
    void request.then(current => {
      if (current && request === this._tabRequest && !this._browserClosed) {
        return this.render({parts: ["sidebar", "results"]});
      }
    });
  }

  _attachPartListeners(partId, htmlElement, options) {
    super._attachPartListeners(partId, htmlElement, options);
    if (partId === "sidebar") {
      const searchInput = htmlElement.querySelector('input[name="swffg-cb-search"]');
      if (searchInput) {
        searchInput.addEventListener("input", (event) => {
          clearTimeout(this._searchDebounce);
          this._searchDebounce = setTimeout(() => this._onSearchInput(event.target.value), SEARCH_DEBOUNCE_MS);
        });
      }
    } else if (partId === "results") {
      htmlElement.addEventListener("scroll", (event) => this._onScrollResults(event));
      htmlElement.addEventListener("dragstart", event => this._onDragStart(event));
    }
  }

  async _loadTab() {
    const version=++this._indexVersion,tab=this.currentTabDef;
    const current=()=>version===this._indexVersion&&!this._browserClosed;
    try {
      const index=await CompendiumBrowser._fetchIndex(tab, this._equipmentPack);
      if(!current())return;
      this._fullIndex=index;
      this._collectAvailableTags();
      this._applyFilters();
    } catch (err) {
      if(!current())return;
      CONFIG.logger.error(`CompendiumBrowser: failed to load index`, err);
      ui.notifications.error(game.i18n.localize("SWFFG.CompendiumBrowser.Errors.LoadFailed"));
      this._fullIndex = [];
      this._availableTags = [];
      this._applyFilters();
    } finally {
      if(current())this._loading = false;
    }
    return current();
  }

  async _refresh() {
    this._applyFilters();
    await this.render({ parts: ["sidebar", "results"] });
  }

  _refreshCount() {
    const el = this.element?.querySelector(".cb-count");
    if (!el) return;
    const count = game.i18n.format("SWFFG.CompendiumBrowser.ResultsCount", { count: this._filtered.length });
    const note = this._selectedTags.size
      ? `<span class="cb-filtered-note">(${this._selectedTags.size} ${game.i18n.localize("SWFFG.CompendiumBrowser.TagsSelected")})</span>`
      : "";
    el.innerHTML = `<span>${count}</span>${note}`;
  }

  static async _fetchIndex(tabDef, equipmentPack) {
    const types = new Set(tabDef.types);
    const matches = entry => types.has(entry.type);
    const packs = game.packs.filter(pack => pack.visible && pack.metadata.type === tabDef.documentClass
      && (!equipmentPack || pack.collection === equipmentPack) && packMayContain(pack, matches));
    const indexFields = ["img", "type", "system.metadata.tags"];
    const results = [];
    for (const {pack, index} of await compendiumIndexLoader.load(packs, indexFields)) {
      for (const entry of index) {
        if (!matches(entry)) continue;
        const tags = (entry["system.metadata.tags"] ?? entry.system?.metadata?.tags)
          || (entry["system.tags"] ?? entry.system?.tags) || (entry["data.metadata.tags"] ?? entry.data?.metadata?.tags);
        results.push({
          uuid: entry.uuid,
          name: entry.name,
          type: entry.type,
          img: entry.img,
          tags: Array.isArray(tags) ? tags : [],
          packLabel: pack.metadata.label,
        });
      }
    }
    const language = game.i18n.lang;
    results.sort((a, b) => a.name.localeCompare(b.name, language));
    return results;
  }

  _collectAvailableTags() {
    const set = new Set();
    for (const r of this._fullIndex) {
      for (const t of r.tags) if (t) set.add(t);
    }
    this._availableTags = [...set]
      .filter((t) => !IGNORED_TAG_HINTS.has(t) && t !== this._activeTab)
      .sort((a, b) => a.localeCompare(b, game.i18n.lang));
    
  }

  _applyFilters() {
    const term = this._search.trim().toLowerCase();
    const selected = this._selectedTags;
    let filtered = this._fullIndex;
    if (selected.size > 0) {
      filtered = filtered.filter((r) => r.tags.some((t) => selected.has(t)));
    }
    if (term.length > 0) {
      filtered = filtered.filter(
        (r) => r.name.toLowerCase().includes(term) || r.tags.some((t) => t.toLowerCase().includes(term))
      );
    }
    this._pendingPage = null;
    this._filtered = filtered;
    this._galleryEntries = null;
    this._galleryIndex = 0;
    this._renderedCount = Math.min(PAGE_SIZE, this._filtered.length);
  }

  async _onSearchInput(value) {
    this._search = value || "";
    this._applyFilters();

    await this.render({ parts: ["results"] });
    this._refreshCount();
  }

  async _onScrollResults(event) {
    const target = event.currentTarget;
    if (this._loading || this.galleryActive || this._pendingPage || this._renderedCount >= this._filtered.length) return;
    if (target.scrollTop + target.clientHeight < target.scrollHeight - 100) return;

    const list = target.querySelector(".cb-list");
    if (!list) return;
    const results = this._filtered.slice(this._renderedCount, this._renderedCount + PAGE_SIZE);
    this._pendingPage = results;
    try {
      const html = await foundry.applications.handlebars.renderTemplate(ENTRIES_TEMPLATE, {results});
      if (this._pendingPage !== results || !list.isConnected || this.galleryActive || this._browserClosed) return;
      list.insertAdjacentHTML("beforeend", html);
      this._renderedCount += results.length;
      if (this._renderedCount === this._filtered.length) target.querySelector(".cb-load-more")?.remove();
    } finally {
      if (this._pendingPage === results) this._pendingPage = null;
    }
  }

  _resetForNewTab() {
    this._tabRequest = null;
    this._indexVersion++;clearTimeout(this._searchDebounce);
    this._loading = true;
    this._search = "";
    this._selectedTags = new Set();
    this._availableTags = [];
    this._fullIndex = [];
    this._applyFilters();
  }

  static async _onChangeTab(event, target) {
    const tabId = target.dataset.tab;
    if (!tabId || tabId === this._activeTab) return;
    this._activeTab = tabId;
    this._resetForNewTab();
    await this.render({ changedTab: true });
  }

  static async _onToggleTag(event, target) {
    const tag = target.dataset.tag;
    if (!tag) return;
    if (this._selectedTags.has(tag)) this._selectedTags.delete(tag);
    else this._selectedTags.add(tag);
    await this._refresh();
  }

  static async _onClearTags() {
    this._selectedTags.clear();
    await this._refresh();
  }

  static async _onClearSearch() {
    clearTimeout(this._searchDebounce);
    this._search = "";
    await this._refresh();
  }

  static async _onToggleGallery() {
    this._galleryMode = !this._galleryMode;
    await this.render({parts: ['results']});
    this.element?.querySelector('[data-action="toggleGallery"]')?.focus();
  }

  static async _onStepGallery(_event, target) {
    const length = this.galleryEntries.length;
    if (length < 2) return;
    const step = Number(target.dataset.step);
    this._galleryIndex = (this._galleryIndex + step + length) % length;
    await this.render({parts: ['results']});
    this.element?.querySelector('[data-action="stepGallery"][data-step="' + step + '"]')?.focus();
  }

  static async _onOpenEntry(event, target) {
    const uuid = target.closest("[data-uuid]")?.dataset.uuid;
    if (!uuid) return;
    const doc = await fromUuid(uuid);
    if (doc) doc.sheet.render(true);
  }

  async close(options) {
    this._browserClosed=true;this._indexVersion++;clearTimeout(this._searchDebounce);
    return super.close(options);
  }

  _onDragStart(event) {
    const row = event.target.closest('.cb-entry-row[draggable="true"]');
    const uuid = row?.closest("[data-uuid]")?.dataset.uuid;
    if (!uuid) return;
    const data = {type: this.currentTabDef.documentClass, uuid};
    try {
      event.dataTransfer.setData("text/plain", JSON.stringify(data));
    } catch { /* Some drag events have no writable DataTransfer; keep the browser view usable. */ }
  }
}
