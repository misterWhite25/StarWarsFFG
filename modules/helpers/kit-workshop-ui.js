import {renderDiceTokens} from './journal.js';
import {kitDescription} from './equipment-kits.mjs';
import {requestStockInstallation} from './kit-workshop-stock.mjs';
import {loadKitCatalogue, marketKitIndex} from './kit-workshop-catalogue.js';
export {openKitWorkshop} from './kit-workshop-catalogue.js';
import {
  ARCS, FIRING_ARCS, MARKET_MODULE, buyKitAtReference, combinedWeapon, deleteVehicleKit, installationPlan, installVehicleKit, installEquipmentKit,
  kitStockSource, kitTypeMatches, minimumSlots, modificationOptions, normalizeKitText,
  remainingSlots, requiredSlots, resolveVehicleMod, stowedKitData, vehicleTarget, verifyModAttempt,
  workshopState, workshopText as tr,
} from './kit-workshop.js';

const {ApplicationV2, DialogV2} = foundry.applications.api;
const windows = new Map();
const atlasModule = 'swffg-compendium-bilingual-steelers-planets';
const market = () => game.modules.get(MARKET_MODULE)?.api?.market;
// The atlas returns a deep copy of every record. Keep only the fields used by the picker.
const planetIndexes = new WeakMap();
function marketPlanets(atlas) {
  const language = game.i18n.lang;
  const cached = planetIndexes.get(atlas);
  if (cached?.language === language) return cached.promise;

  const records = atlas.getMarketPlanets ? atlas.getMarketPlanets() : atlas.findPlanets({});
  const promise = records.then(planets => {
    const collator = new Intl.Collator(language);
    return planets.map(planet => ({
      key: planet.key,
      name: planet.name,
      searchNames: [planet.name, ...(planet.aliases ?? []), ...(planet.mapNodeNames ?? (planet.mapNodes ?? []).map(node => node.name))].map(normalizeKitText),
    })).sort((a, b) => collator.compare(a.name, b.name));
  }).catch(() => {
    if (planetIndexes.get(atlas)?.promise === promise) planetIndexes.delete(atlas);
    return null;
  });
  planetIndexes.set(atlas, {language, promise});
  return promise;
}

const money = amount => new Intl.NumberFormat(game.i18n.lang).format(amount);
const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[char]);
const local = key => game.i18n.localize(key);
const arcLabels = {
  fore: 'SWFFG.UI.Vehicle.Fore', aft: 'SWFFG.UI.Vehicle.Aft', port: 'SWFFG.UI.Vehicle.Port',
  starboard: 'SWFFG.UI.Vehicle.Starboard', dorsal: 'SWFFG.VehicleFiringArcDorsal', ventral: 'SWFFG.VehicleFiringArcVentral',
};
const arcLabel = arc => local(arcLabels[arc]);
const checked = state => state ? 'checked' : '';
const disabled = state => state ? 'disabled' : '';
const options = (values, current) => values.map(([key, name]) =>
  '<option value="' + escape(key) + '" ' + (key === current ? 'selected' : '') + '>' + escape(name) + '</option>').join('');
const inputLabel = (label, control, hint) => {
  const tooltip = hint ? ' <i class="fa-solid fa-circle-info" role="img" tabindex="0" data-tooltip="' +
    escape(hint) + '" aria-label="' + escape(hint) + '"></i>' : '';
  return '<label><span>' + escape(label) + tooltip + '</span>' + control + '</label>';
};
const select = (name, label, values, current) => inputLabel(label,
  '<select name="' + name + '">' + options(values, current) + '</select>');
const action = (id, label, inactive = false, extra = '') =>
  '<button type="button" data-kit-action="' + id + '" ' + disabled(inactive) + ' ' + extra + '>' + escape(label) + '</button>';

function eligibleBuyer(actor, canParticipate) {
  return actor?.isOwner && (canParticipate ? canParticipate(actor) : actor.type === 'character');
}

function ownedMechanics() {
  const canParticipate = market()?.canParticipate;
  return game.actors.filter(actor => eligibleBuyer(actor, canParticipate))
    .sort((a, b) => Number(b.id === game.user.character?.id) - Number(a.id === game.user.character?.id)
      || a.name.localeCompare(b.name, game.i18n.lang));
}

function entriesFor(target, given, marketRows, indexed) {
  const all = game.items.filter(item => kitTypeMatches(target, item) && item.isOwner)
    .map(item => ({id: item.uuid, name: item.name, kit: item, group: tr('World'), search: item.name}));
  for (const {pack, index} of indexed) {
    for (const kit of index) {
      const id = 'Compendium.' + pack.collection + '.Item.' + kit._id;
      if (!kitTypeMatches(target, kit, id)) continue;
      const names = marketRows?.get(id)?.names;
      all.push({id, name: names?.[game.i18n.lang] ?? kit.name, kit: {...kit, sourceUuid: id},
        group: pack.title, search: [kit.name, names?.fr, names?.en].filter(Boolean).join(' ')});
    }
  }
  if (given && !all.some(row => row.id === given.uuid)) all.unshift({
    id: given.uuid, name: given.name, kit: given, group: tr('World'), search: given.name,
  });
  const collator = new Intl.Collator(game.i18n.lang, {sensitivity: 'base'});
  all.sort((a, b) => collator.compare(a.name, b.name));
  return new Map(all.map(row => [row.id, row]));
}

function catalogueSearch(row) {
  return row ? (row.searchKey ??= normalizeKitText(row.search)) : '';
}

class KitWorkshop extends ApplicationV2 {
  static DEFAULT_OPTIONS = {classes: ['starwarsffg', 'themed', 'ffg-kit-workshop'], window: {resizable: true},
    position: {width: 940, height: 720}};

  planetRequest = 0;

  constructor(sheet, target, request, catalogue) {
    const {width, height} = KitWorkshop.DEFAULT_OPTIONS.position;
    super({window: {title: tr('For', {name: target.name})},
      position: {width: Math.min(width, innerWidth - 32), height: Math.min(height, innerHeight - 40)}});
    this.sheet = sheet;
    this.target = target;
    this.key = target.uuid;
    this.request = request;
    this.catalogue = catalogue;
    this.query = '';
    this.type = request.type ?? '';
    this.onlyFits = true;
    this.page = 0;
    this.selected = request.source ?? null;
    this.entry = null;
    this.channel = 'auto';
    this.planet = '';
    this.pickers = {};
    this.reviewed = false;
  }

  async _renderHTML() {
    if (!this.rows) {
      const {indexed, marketRows} = this.catalogue ?? await loadKitCatalogue(this.target, this.request.source);
      this.catalogue = null;
      this.atlas = market() && game.modules.get(atlasModule)?.api;
      this.marketRows = marketRows;
      this.rows = entriesFor(this.target, this.request.source, marketRows, indexed);
    }
    if (!this.root) {
      const root = this.root = document.createElement('section');
      root.className = 'ffg-workshop-content';
      root.addEventListener('click', event => {
        const option = event.target.closest('[data-kit-planet-index]');
        if (option) {
          this.choosePlanet(Number(option.dataset.kitPlanetIndex));
          return;
        }
        if (event.target.name === 'planet' && event.target.getAttribute('aria-expanded') === 'false') {
          this.showPlanets();
        }
        const button = event.target.closest('[data-kit-action]');
        if (button) void this.execute(button.dataset.kitAction, button.dataset.uuid);
      });
      root.addEventListener('change', event => this.change(event.target));
      root.addEventListener('input', ({target}) => {
        if (target.name === 'query') {
          this.query = target.value;
          this.page = 0;
          this.drawResults(true);
        } else if (target.name === 'planet') {
          this.planetDraft = target.value === this.planet ? undefined : target.value;
          this.updatePlanetActions();
          this.showPlanets();
        }
      });
      root.addEventListener('keydown', event => {
        if (event.target.name === 'planet') this.handlePlanetKeys(event);
      });
      root.addEventListener('mousedown', event => {
        if (event.target.closest('[data-kit-planet-index]')) event.preventDefault();
      });
      root.addEventListener('focusin', event => {
        if (event.target.name === 'planet') this.showPlanets();
      });
      root.addEventListener('focusout', event => {
        if (event.target.name !== 'planet') return;
        this.closePlanets();
        const feedback = root.querySelector('[data-kit-planet-feedback]');
        if (this.pendingPlanet && !feedback.textContent) feedback.textContent = tr('UnknownPlanet');
      });
      if (this.selected) this.entry = this.rows.get(this.selected.uuid);
      this.draw();
    }
    return this.root;
  }

  _replaceHTML(root, content) { content.replaceChildren(root); }

  stocks(buyers = ownedMechanics()) {
    const actors = new Set([...(vehicleTarget(this.target) ? [this.target] : []),
      ...(this.target.actor?.isOwner ? [this.target.actor] : []), ...buyers]);
    const stocks = [];
    for (const actor of actors) {
      for (const item of actor.items) {
        const source = kitStockSource(item);
        if (source && Number(item.system.quantity?.value ?? 1) > 0) stocks.push({actor, item, source});
      }
    }
    return stocks;
  }

  get stock() {
    return this.selectedStock ? this.stocks().find(row => row.item.uuid === this.selectedStock)?.item : undefined;
  }
  get spec() {
    return {uuid: this.entry?.id, actorUuid: this.buyer, channel: this.channel,
      planetKey: this.planetKey ?? null};
  }
  get sellerMarket() {
    const uuid = this.entry?.id;
    const listed = this.marketRows?.has(uuid) ?? uuid?.startsWith('Compendium.' + MARKET_MODULE + '.');
    return listed ? market() : null;
  }

  get buyerActor() {
    const actor = game.actors.find(person => person.uuid === this.buyer);
    return eligibleBuyer(actor, market()?.canParticipate) ? actor : undefined;
  }
  get hasOffer() { return this.offer === JSON.stringify(this.spec); }
  get marketReady() { return Boolean(this.sellerMarket?.prepareAvailability); }
  get pendingPlanet() { return this.marketReady && this.planetDraft !== undefined; }
  get canSearch() {
    return !this.busy && !this.rolling && Boolean(this.buyerActor) && !this.pendingPlanet &&
      (this.marketReady || Number.isFinite(Number(this.selected?.system.rarity?.value ?? NaN)));
  }
  get canBuy() {
    const price = Number(this.selected?.system.price?.value);
    return !this.busy && Boolean(this.buyerActor) && this.hasOffer && !this.pendingPlanet &&
      (this.marketReady || (Number.isFinite(price) && price > 0));
  }

  drawResults(resetScroll = false, stocks = this.stocks()) {
    const results = this.root.querySelector('[data-kit-results]');
    const scrollTop = resetScroll ? 0 : results.scrollTop;
    const query = normalizeKitText(this.query.trim());
    const free = remainingSlots(this.target);
    // Every ship weapon shares one of two minimum replacement costs on this vehicle.
    // Recalculate on each draw so installing or removing a weapon takes effect immediately.
    const weaponSlots = new Map();
    const slotsFor = kit => {
      if (kit.type !== 'shipweapon') return requiredSlots(kit);
      const linked = combinedWeapon(kit);
      if (!weaponSlots.has(linked)) weaponSlots.set(linked, minimumSlots(this.target, kit));
      return weaponSlots.get(linked);
    };
    const fits = (kit, sourceUuid) => slotsFor(kit) <= Math.max(0, free) && !['RequiresHyperdrive','HyperdriveAlreadyInstalled','AlreadySuperior','Incompatible','UnknownSlots']
      .includes(installationPlan(this.target, kit, {sourceUuid}).reason);
    const matchesCategory = kit => !this.type || this.type === kit.type || (kit.type === 'itemattachment' && this.type === kit.system?.type);
    const display = [];
    for (const {actor, item, source} of stocks) {
      const catalogue = this.rows.get(source);
      const kit = stowedKitData(item) ?? catalogue?.kit;
      if (query && !(normalizeKitText(item.name) + ' ' + catalogueSearch(catalogue)).includes(query)) continue;
      if (!kit || !kitTypeMatches(this.target, kit, source) || !matchesCategory(kit) || (this.onlyFits && !fits(kit, source))) continue;
      display.push([item.uuid, catalogue?.name ?? item.name, actor === this.target ? tr('Cargo') : actor.name, kit]);
    }
    for (const row of this.rows.values()) {
      if (matchesCategory(row.kit) && (!query || catalogueSearch(row).includes(query)) && (!this.onlyFits || fits(row.kit, row.id))) {
        display.push([row.id, row.name, row.group, row.kit]);
      }
    }
    const pageSize = 14;
    const max = Math.max(0, Math.ceil(display.length / pageSize) - 1);
    this.page = Math.min(this.page, max);
    const rows = display.slice(this.page * pageSize, (this.page + 1) * pageSize);
    results.innerHTML = rows.length ? rows.map(([uuid, name, group, kit]) => {
      const slots = slotsFor(kit);
      const count = kit.type === 'shipweapon' && slots === 0 ? tr('WeaponSlots') : tr('Slots', {count: slots});
      const pressed = (this.selectedStock ?? this.entry?.id) === uuid;
      return '<button type="button" class="ffg-kit-entry" data-kit-action="select" data-uuid="' + escape(uuid) + '" aria-pressed="' + pressed + '">' +
        '<span class="ffg-kit-entry-name"><strong>' + escape(name) + '</strong><small>' + escape(group) + '</small></span>' +
        '<small class="ffg-kit-entry-slots">' + escape(count) + '</small></button>';
    }).join('') : '<p>' + escape(tr('NoMatches')) + '</p>';
    results.scrollTop = scrollTop;
    this.root.querySelector('[data-kit-pagination]').innerHTML = max ? action('previous', tr('Previous'), this.page === 0)
      + '<span>' + (this.page + 1) + ' / ' + (max + 1) + '</span>' + action('next', tr('Next'), this.page === max) : '';
  }

  draw(resetResultsScroll = false) {
    const resultsScrollTop = resetResultsScroll ? 0 : this.root.querySelector('[data-kit-results]')?.scrollTop ?? 0;
    const buyers = ownedMechanics();
    this.buyer ??= (buyers.find(actor => actor === this.target.actor) ?? buyers[0])?.uuid ?? '';
    const stocks = this.stocks(buyers);
    const stock = this.selectedStock ? stocks.find(row => row.item.uuid === this.selectedStock)?.item : undefined;
    const armour = this.target.type === 'armour';
    const categories = vehicleTarget(this.target)
      ? [['shipattachment', tr('Kits')], ['shipweapon', tr('Weapons')]]
      : [[armour ? 'armour' : 'weapon', tr(armour ? 'ArmorKits' : 'WeaponKits')], ['all', tr('UniversalKits')]];
    const status = '<p class="ffg-kit-message" role="status">' + escape(this.message ?? '') + '</p>';
    this.root.innerHTML =
      '<div class="ffg-kit-toolbar"><div class="ffg-kit-filters">' +
      inputLabel(tr('Search'), '<input type="search" name="query" value="' + escape(this.query) + '">') +
      select('type', tr('Category'), [['', tr('All')], ...categories], this.type) +
      '</div><div class="ffg-kit-capacity">' +
      inputLabel(tr('OnlyFits'), '<input type="checkbox" name="onlyFits" ' + checked(this.onlyFits) + '>') +
      '<strong>' + escape(tr('Remaining', {count: remainingSlots(this.target)})) + '</strong></div></div>' +
      '<div class="ffg-kit-columns"><div class="ffg-kit-results"><div data-kit-results></div><div class="ffg-kit-pagination" data-kit-pagination></div></div>' +
      '<section class="ffg-kit-detail">' + (this.selected ? this.detail(this.selected, stock, buyers) : '<p>' + escape(tr('Choose')) + '</p>') +
      status + '</section></div>';
    this.drawResults(false, stocks);
    this.root.querySelector('[data-kit-results]').scrollTop = resultsScrollTop;
  }

  async showPlanets() {
    const input = this.root.querySelector('[name="planet"]');
    const list = this.root.querySelector('[data-kit-planets]');
    const feedback = this.root.querySelector('[data-kit-planet-feedback]');
    if (!this.planets) {
      const request = ++this.planetRequest;
      list.setAttribute('aria-busy', 'true');
      feedback.textContent = local('SWFFG.UI.Item.Loading');
      this.planets = await marketPlanets(this.atlas);
      if (request !== this.planetRequest || !input.isConnected) return;
      list.removeAttribute('aria-busy');
    }
    const normalized = normalizeKitText(input.value.trim());
    const limit = 8;
    const groups = [[], [], []];
    for (const planet of this.planets ?? []) {
      const names = planet.searchNames;
      const rank = names.includes(normalized) ? 0 : names.some(name => name.startsWith(normalized)) ? 1 :
        names.some(name => name.includes(normalized)) ? 2 : -1;
      if (rank >= 0 && groups[rank].length < limit) groups[rank].push(planet);
      if (groups[0].length === limit) break;
    }
    this.planetChoices = groups.flat().slice(0, limit);
    if (!normalized) this.planetChoices.unshift(null);
    feedback.textContent = this.planetChoices.length ? '' : tr('NoPlanets');
    list.innerHTML = this.planetChoices.map((planet, index) =>
      '<li role="option" aria-selected="false" id="' + list.id + '-' + index + '" data-kit-planet-index="' + index + '">' +
      escape(planet?.name ?? tr('DefaultMarket')) + '</li>').join('');
    list.hidden = !this.planetChoices.length;
    input.setAttribute('aria-expanded', String(!list.hidden));
    input.setAttribute('aria-invalid', String(list.hidden));
    input.removeAttribute('aria-activedescendant');
  }

  closePlanets() {
    const input = this.root.querySelector('[name="planet"]');
    const list = this.root.querySelector('[data-kit-planets]');
    if (!input || !list) return;
    this.planetRequest++;
    if (list.hasAttribute('aria-busy')) {
      list.removeAttribute('aria-busy');
      this.root.querySelector('[data-kit-planet-feedback]').textContent = '';
    }
    list.hidden = true;
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
  }

  choosePlanet(index) {
    if (this.busy || !Object.hasOwn(this.planetChoices, index)) return;
    const planet = this.planetChoices[index];
    this.planetKey = planet?.key;
    this.planet = planet?.name ?? '';
    this.planetDraft = undefined;
    this.quote = null;
    this.message = '';
    this.draw();
    this.root.querySelector('[name="planet"]')?.focus({preventScroll: true});
    this.closePlanets();
  }

  handlePlanetKeys(event) {
    if (!['ArrowDown', 'ArrowUp', 'Enter', 'Escape'].includes(event.key)) return;
    const input = event.target;
    const list = this.root.querySelector('[data-kit-planets]');
    if (event.key === 'Escape') {
      if (list.hidden && !list.hasAttribute('aria-busy') && !this.pendingPlanet) return;
      event.preventDefault();
      event.stopPropagation();
      input.value = this.planet;
      input.removeAttribute('aria-invalid');
      this.planetDraft = undefined;
      this.root.querySelector('[data-kit-planet-feedback]').textContent = '';
      this.updatePlanetActions();
      this.closePlanets();
      return;
    }
    event.preventDefault();
    if (list.hidden) this.showPlanets();
    const options = [...list.children];
    if (!options.length) return;
    const active = options.findIndex(option => option.id === input.getAttribute('aria-activedescendant'));
    if (event.key === 'Enter') {
      this.choosePlanet(Math.max(0, active));
      return;
    }
    const direction = event.key === 'ArrowDown' ? 1 : -1;
    const next = active < 0 && direction < 0 ? options.length - 1 : (active + direction + options.length) % options.length;
    options[active]?.setAttribute('aria-selected', 'false');
    options[next].setAttribute('aria-selected', 'true');
    input.setAttribute('aria-activedescendant', options[next].id);
    options[next].scrollIntoView({block: 'nearest'});
  }

  updatePlanetActions() {
    this.root.querySelector('[data-kit-action="search"]').disabled = !this.canSearch;
    this.root.querySelector('[data-kit-action="buy"]').disabled = !this.canBuy;
  }

  detail(kit, stock, buyers) {
    const plan = installationPlan(this.target, stowedKitData(stock) ?? kit, {...this.pickers, sourceUuid: this.entry?.id});
    const actor = buyers.find(person => person.uuid === this.buyer);
    const weapon = kit.type === 'shipweapon';
    const rating = Number(kit.system.rarity?.value ?? NaN);
    const price = Number(kit.system.price?.value ?? NaN);
    const restricted = Boolean(kit.system.rarity?.isrestricted);
    const arcChoices = [['', tr('ChooseArc')], ...(weapon ? FIRING_ARCS : ARCS).map(arc => [arc, arcLabel(arc)])];
    const translated = game.i18n.lang === 'fr' ? this.marketRows?.get(this.entry?.id)?.description : undefined;
    const descriptionText = plan.profile === 'superior'
      ? tr(this.target.type === 'armour' ? 'SuperiorArmour' : 'SuperiorWeapon')
      : kitDescription(kit, translated ?? kit.system.description, this.entry?.id);
    const descriptionMarkup = descriptionText.replace(/\s+/g, ' ')
      .replace(/<\/(?:p|li|div|h[1-6])>|<br\s*\/?>/gi, '$&\n');
    const description = new DOMParser().parseFromString(descriptionMarkup, 'text/html').body.textContent.trim();
    const excerpt = description.length > 900 ? description.slice(0, 900).trimEnd() + '…' : description;
    const paragraphs = excerpt.split('\n').map(line => line.trim()).filter(Boolean)
      .map(line => '<p>' + renderDiceTokens(escape(line)) + '</p>').join('');
    const knownPrice = Number.isFinite(price) && price > 0;
    const formattedPrice = this.quote || knownPrice ? tr('Price', {price: money(this.quote?.price ?? price)}) : tr('OnQuote');
    const cannotInstall = this.busy || Boolean(plan.reason || (plan.needsArc && !this.pickers.arc) || (plan.requiresReview && !this.reviewed));
    const slots = plan.remaining - plan.after;
    const slotLabel = tr('RequiredSlots', {count: Number.isSafeInteger(slots) && slots >= 0 ? slots : '?'});
    const summary = '<header class="ffg-kit-summary"><h3>' + escape(this.entry?.name ?? kit.name) + '</h3>' +
      '<div class="ffg-kit-summary-info"><div class="ffg-kit-meta"><span>' + escape(formattedPrice) + '</span><span>' +
      escape(tr('Rarity', {rank: Number.isFinite(rating) ? rating : '?'})) + '</span><span>' + escape(slotLabel) + '</span>' +
      (restricted ? '<span>' + escape(tr('Restricted')) + '</span>' : '') + '</div>' +
      (this.entry?.id || kit.sheet ? action('open', tr('OpenSheet'), false, 'class="ffg-kit-sheet-link"') : '') + '</div>' +
      (paragraphs ? '<div class="ffg-kit-description">' + paragraphs + '</div>' : '') + '</header>';
    const mountingFields = (weapon ? select('replaceId', tr('Mount'), [['', tr('AddWeapon')], ...this.target.items.filter(item => item.type === 'shipweapon')
      .map(item => [item.id, tr('ReplaceWeapon', {name: item.name})])], this.pickers.replaceId) +
      inputLabel(tr('Combined'), '<input name="combined" type="checkbox" ' + checked(this.pickers.combined || combinedWeapon(kit)) + ' ' + disabled(combinedWeapon(kit)) + '>', tr('CombinedHint')) : '') +
      (plan.needsArc ? select('arc', tr('Arc'), arcChoices, this.pickers.arc) : '');
    const installButton = stock ? action('install', tr('Install'), cannotInstall)
      : game.user.isGM ? action('grant', tr('GMGrant'), cannotInstall) : '';
    const mounting = '<section class="ffg-kit-section"><h4>' + escape(tr('Installation')) + '</h4>' +
      (mountingFields ? '<div class="ffg-kit-mounting-fields">' + mountingFields + '</div>' : '') +
      '<p class="ffg-kit-plan">' + escape(plan.reason ? tr(plan.reason) : tr('Plan', {slots, before: plan.remaining, after: plan.after})) + '</p>' +
      (plan.effects.length ? '<ul>' + plan.effects.map(effect => '<li>' + escape(effectLabel(effect)) + '</li>').join('') + '</ul>' : '') +
      (workshopState(stowedKitData(stock))?.outOfService ? '<p>' + escape(tr('Broken')) + '</p>' : '') +
      (plan.requiresReview ? inputLabel(tr('Review'), '<input type="checkbox" name="reviewed" ' + checked(this.reviewed) + '>') : '') +
      (stock ? '<p>' + escape(tr('ReadyStock', {name: stock.parent.name})) + '</p>' : '') +
      (installButton ? '<div class="ffg-kit-detail-actions">' + installButton + '</div>' : '') + '</section>';
    if (stock) return summary + mounting;

    const list = 'ffg-kit-planets-' + escape(this.id);
    const place = this.marketReady && (this.atlas?.getMarketPlanets || this.atlas?.findPlanets) ? '<div class="ffg-kit-planet-picker">' +
      inputLabel(tr('Planet'), '<input type="text" name="planet" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="' +
        list + '" aria-describedby="' + list + '-feedback" autocomplete="off" spellcheck="false" value="' +
        escape(this.planetDraft ?? this.planet) + '" placeholder="' + escape(tr('SearchPlanet')) + '">') +
      '<ul id="' + list + '" role="listbox" aria-label="' + escape(tr('Planet')) + '" data-kit-planets hidden></ul>' +
      '<p id="' + list + '-feedback" role="status" data-kit-planet-feedback>' +
      (this.pendingPlanet ? escape(tr('UnknownPlanet')) : '') + '</p></div>' : '';
    return summary + mounting + '<section class="ffg-kit-section"><h4>' + escape(tr('Purchase')) + '</h4>' +
      '<div class="ffg-kit-purchase-fields">' + select('buyer', tr('Buyer'), [['', tr('ChooseBuyer')], ...buyers.map(person => [person.uuid, person.name])], this.buyer) +
      place +
      select('channel', tr('Channel'), [['auto', tr('Automatic')], ['black', tr('BlackMarket')], ...(restricted ? [] : [['legal', tr('Legal')]])], this.channel) + '</div>' +
      (actor ? '<p class="ffg-kit-balance">' + escape(tr('Balance', {credits: money(actor.system.stats?.credits?.value ?? 0)})) + '</p>' : '') +
      '<div class="ffg-kit-detail-actions">' +
      action('search', tr('FindSeller'), !this.canSearch) +
      action('buy', tr('Buy'), !this.canBuy) + '</div></section>';
  }

  change(control) {
    const {name, value} = control;
    if (name === 'query' || name === 'planet') return;
    if (name === 'onlyFits') this.onlyFits = control.checked;
    if (name === 'type') this.type = value;
    if (name === 'reviewed') this.reviewed = control.checked;
    if (name === 'buyer' || name === 'channel') {
      this[name] = value;
      this.quote = null;
    }
    if (['arc', 'replaceId', 'combined'].includes(name)) this.pickers[name] = name === 'combined' ? control.checked : value;
    const filtersChanged = name === 'type' || name === 'onlyFits';
    if (filtersChanged) this.page = 0;
    this.draw(filtersChanged);
  }

  async execute(name, uuid) {
    if (this.busy) return;
    if (name === 'previous' || name === 'next') { this.page += name === 'next' ? 1 : -1; this.drawResults(true); return; }
    this.busy = true;
    this.message = '';
    try {
      if (name === 'select') {
        const stock = this.stocks().find(row => row.item.uuid === uuid);
        const id = stock?.source ?? uuid;
        const row = this.marketRows?.get(id);
        const needsDescription = game.i18n.lang === 'fr' && row && !('description' in row);
        const [selected, details] = await Promise.all([
          stowedKitData(stock?.item) ?? fromUuid(id),
          needsDescription && market() ? marketKitIndex(market(), true) : null,
        ]);
        if (details) this.marketRows = details;
        if (!selected) throw Error(tr('StockMissing'));
        if (!kitTypeMatches(this.target, selected, id)) throw Error(tr('Incompatible'));
        this.selectedStock = stock?.item.uuid;
        this.selected = selected;
        this.entry = this.rows.get(id) ?? {id, name: selected.name};
        this.pickers = {};
        this.reviewed = false;
        this.quote = null;
      } else if (name === 'open') {
        const sheet = this.selected.sheet ?? (this.entry?.id ? (await fromUuid(this.entry.id))?.sheet : null);
        if (!sheet) throw Error(tr('SheetUnavailable'));
        await sheet.render({force: true});
      } else if (name === 'search') await this.findSeller();
      else if (name === 'buy') await this.buy();
      else if (name === 'install' || name === 'grant') {
        const stock = this.stock;
        if (name === 'install' && !stock) throw Error(tr('StockMissing'));
        if (name === 'grant' && !game.user.isGM) throw Error(tr('Forbidden'));
        const params = {...this.pickers, reviewed: this.reviewed, sourceUuid: this.entry.id};
        if (name === 'install') await requestStockInstallation(this.target, stock, params);
        else if (vehicleTarget(this.target)) await installVehicleKit(this.target, this.selected, params);
        else await installEquipmentKit(this.target, this.selected, null, this.reviewed, this.entry.id);
        this.message = tr('Installed', {name: this.entry.name});
        this.selectedStock = null;
        this.selected = null;
        this.entry = null;
        this.offer = null;
        this.quote = null;
      }
    } catch (error) { this.message = error.message; }
    finally { this.busy = false; if (this.rendered) this.draw(); }
  }

  async findSeller() {
    const actor = this.buyerActor;
    if (!actor || this.rolling) return;
    if (this.pendingPlanet) throw Error(tr('UnknownPlanet'));
    const spec = this.spec;
    const key = JSON.stringify(spec);
    this.quote = null;
    this.offer = null;
    const label = this.entry.name;
    const api = this.sellerMarket;
    const restricted = this.selected.system.rarity?.isrestricted || spec.channel === 'black';
    const difficulty = Math.max(0, Math.min(5, Math.floor(Number(this.selected.system.rarity?.value) / 2)));
    if (!api && !Number.isFinite(difficulty)) throw Error(tr('UnknownRarity'));
    const builder = api?.prepareAvailability ? await api.prepareAvailability(spec)
      : await game.ffg.DiceHelpers.rollSkillByKey(actor.id, restricted ? 'Streetwise' : 'Negotiation', difficulty,
        tr('SellerRoll', {name: label}), null, {render: false});
    if (!builder) throw Error(tr('NoRoll'));
    this.rolling = true;
    this.message = tr('RollOpened');
    builder._kitWorkshop = {resolve: async roll => {
      this.offer = Number(roll.ffg?.success) > 0 ? key : null;
      this.message = this.offer ? tr('SellerFound', {name: label}) : tr('SellerMissing', {name: label});
      this.rolling = false;
      if (this.rendered) { this.draw(); this.bringToFront(); }
    }, close: () => {this.rolling = false; if (this.rendered) this.draw();}};
    if (!builder.rendered) await builder.render({force: true});
  }

  async buy() {
    if (this.pendingPlanet) throw Error(tr('UnknownPlanet'));
    const actor = this.buyerActor;
    if (!this.hasOffer || !actor) throw Error(tr('FindFirst'));
    const spec = this.spec;
    const kit = this.selected;
    const api = this.sellerMarket;
    const quote = api?.quotePurchase ? await api.quotePurchase(game.user, spec) : {price: Number(kit.system.price?.value)};
    if (!Number.isFinite(quote.price) || quote.price <= 0) throw Error(tr('OnQuote'));
    this.quote = quote;
    this.draw();
    const confirmed = await DialogV2.confirm({window: {title: tr('Buy')}, classes: ['starwarsffg', 'themed'],
      content: '<p>' + escape(tr('PurchaseConfirm', {name: this.entry.name, price: money(quote.price), buyer: actor.name})) + '</p>', rejectClose: false});
    if (!confirmed) return;
    let item;
    if (api?.purchase) {
      this.purchaseIds ??= new Map();
      const key = JSON.stringify(spec);
      if (!this.purchaseIds.has(key)) this.purchaseIds.set(key, foundry.utils.randomID(24));
      const receipt = await api.purchase({...spec, price: quote.price}, {id: this.purchaseIds.get(key)});
      item = actor.items.find(item => item.getFlag(MARKET_MODULE, 'purchase')?.id === receipt.id);
      if (!item) throw Error(tr('PurchaseRecorded'));
      this.purchaseIds.delete(key);
    } else item = await buyKitAtReference(actor, kit, quote.price);
    this.selectedStock = item.uuid;
    this.offer = null;
    this.message = tr('ReadyStock', {name: actor.name});
  }

  async close(options) {
    windows.delete(this.key);
    return super.close(options);
  }
}

function effectLabel(effect) {
  const key = effect.key.split('.').at(-1);
  const label = ARCS.includes(key) ? tr('ShieldZone', {zone: arcLabel(key)})
    : local(effect.key.includes('hyperdrive') ? 'SWFFG.HyperdrivePrimary'
      : effect.key.includes('systemStrain') ? 'SWFFG.VehicleHullStrain' : 'SWFFG.VehicleSpeed');
  return label + ' ' + (effect.value >= 0 ? '+' : '') + effect.value;
}

export async function showKitWorkshop(sheet, target, request, catalogue) {
  let app = windows.get(target.uuid);
  if (app && ((request.source && app.selected?.uuid !== request.source.uuid) || (request.type && app.type !== request.type))) {
    await app.close();
    app = null;
  }
  if (!app) { app = new KitWorkshop(sheet, target, request, catalogue); windows.set(target.uuid, app); }
  await app.render({force: true});
  app.bringToFront();
}

export async function deleteWorkshopKit(sheet, item) {
  if (!item || !sheet.isEditable) return;
  const accepted = await DialogV2.confirm({window: {title: tr('Delete')}, classes: ['starwarsffg', 'themed'],
    content: '<p>' + escape(tr('DeleteConfirm', {name: item.name})) + '</p>', yes: {label: tr('Delete')}, rejectClose: false});
  if (accepted && sheet.isEditable) await deleteVehicleKit(sheet.actor, item);
}

export async function openWorkshopMod(sheet, item) {
  const option = item && modificationOptions(item)[0];
  if (!item || !option || !sheet.isEditable) return;
  const candidates = ownedMechanics();
  if (!candidates.length) throw Error(tr('ChooseBuyer'));
  const {talentRank} = await import('./roll-talents.js');
  const paid = person => option.cost * (talentRank(person, ['Gearhead', 'As de la mécanique']) > 0 ? .5 : 1);
  const mechanic = select('mechanic', tr('Mechanic'), candidates.map(person => [person.id, person.name]), candidates[0].id);
  const arc = option.profile === 'shields' ? select('arc', tr('Arc'), ARCS.map(arc => [arc, arcLabel(arc)]), '') : '';
  const pick = await DialogV2.prompt({
    window: {title: tr('Modification')}, classes: ['starwarsffg', 'themed'],
    content: mechanic + arc + '<p>' + escape(tr('ToolsAndTime')) + '</p><p data-kit-mod-quote></p>',
    render: (_event, dialog) => {
      const selected = dialog.element.querySelector('[name="mechanic"]');
      const refresh = () => {
        const person = candidates.find(actor => actor.id === selected.value);
        dialog.element.querySelector('[data-kit-mod-quote]').textContent = tr('ModQuote', {cost: money(paid(person)), difficulty: option.difficulty});
      };
      selected.addEventListener('change', refresh);
      refresh();
    },
    ok: {label: tr('PrepareMod'), callback: (_event, button) => ({
      actor: candidates.find(actor => actor.id === button.form.elements.mechanic.value),
      arc: button.form.elements.arc?.value,
    })}, rejectClose: false,
  });
  if (!pick) return;
  const cost = paid(pick.actor);
  const validate = () => verifyModAttempt(sheet.actor, item, option, pick.actor, cost, pick.arc);
  validate();
  const builder = await game.ffg.DiceHelpers.rollSkillByKey(pick.actor.id, 'Mechanics', option.difficulty,
    tr('ModRoll', {name: item.name, cost: money(cost)}), null, {render: false});
  if (!builder) throw Error(tr('NoRoll'));
  builder._kitWorkshop = {validate, resolve: async roll => {
    const result = await resolveVehicleMod(sheet.actor, item, option, pick.actor, cost, pick.arc, roll);
    ui.notifications.info(tr(result === 'success' ? 'Modified' : result === 'broken' ? 'Broken' : 'Failed'));
  }};
  await builder.render({force: true});
}
