import { SYSTEM_ID } from "../system-id.mjs";
import {compendiumIndexLoader} from './compendium-index-loader.mjs';
import {localizeSystem} from './system-localization.mjs';

const key = 'SWFFG.UI.ArtworkReview.';
const label = (name, values) => localizeSystem(key + name, values);
const imagePath = document => document?._source?.img ?? document?.img;
const sourcePattern = /^Compendium\.([^.]+\.[^.]+)\.(?:(Actor|Item)\.)?([^.]+)$/;
const normalize = value => String(value ?? '').normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

export function artworkSource(document) {
  const sources = [document._stats?.compendiumSource, document.flags?.core?.sourceId, document.flags?.[SYSTEM_ID]?.ffgUuid];
  for (const uuid of sources) {
    const match = typeof uuid === 'string' && uuid.match(sourcePattern);
    if (!match) continue;
    const [, packId, type, id] = match;
    if (!type || type === document.documentName) return {packId, id};
  }
  return null;
}

function worldSheets() {
  const actors = Array.from(game.actors);
  return [...actors, ...game.items, ...actors.flatMap(actor => Array.from(actor.items))]
    .filter(document => document.isOwner && !document.pack && !document.inCompendium);
}

async function compareArtwork() {
  const candidates = worldSheets().flatMap(document => {
    const source = artworkSource(document);
    const pack = source && game.packs.get(source.packId);
    return pack?.documentName === document.documentName ? [{document, source, pack}] : [];
  });
  const result = await compendiumIndexLoader.load(new Set(candidates.map(entry => entry.pack)), ['img']);
  const indexes = new Map(result.map(({pack, index}) => [pack, index]));
  const collator = new Intl.Collator(game.i18n.lang, {sensitivity: 'base'});
  return candidates.flatMap(({document, source, pack}) => {
    const oldImage = imagePath(document);
    const newImage = indexes.get(pack)?.get?.(source.id)?.img;
    return newImage && oldImage !== newImage ? [{
      uuid: document.uuid, name: document.name, owner: document.parent?.name,
      oldImage, newImage, source, packLabel: pack.title,
    }] : [];
  }).sort((a, b) => collator.compare(a.name, b.name));
}

export async function applyArtwork(row) {
  if (!game.user.isGM) return false;
  const document = await fromUuid(row.uuid);
  if (!document?.isOwner || document.pack || document.inCompendium) return false;
  const source = artworkSource(document);
  if (source?.packId !== row.source.packId || source.id !== row.source.id) return false;
  const pack = game.packs.get(source.packId);
  if (pack?.documentName !== document.documentName) return false;
  const currentSource = await pack.getDocument(source.id);
  if (imagePath(currentSource) !== row.newImage || imagePath(document) !== row.oldImage) return false;
  await document.update({img: row.newImage});
  return true;
}

function element(tag, attributes = {}, ...children) {
  const node = Object.assign(document.createElement(tag), attributes);
  node.append(...children);
  return node;
}

function preview(title, url) {
  const figure = element('figure', {}, element('figcaption', {textContent: title}));
  if (url) {
    const image = element('img', {loading: 'lazy', alt: title, src: url});
    image.addEventListener('error', () => image.replaceWith(element('p', {textContent: label('Unavailable')})), {once: true});
    figure.append(image);
  } else figure.append(element('p', {textContent: label('Unavailable')}));
  return figure;
}

class ArtworkReview extends foundry.applications.api.ApplicationV2 {
  static DEFAULT_OPTIONS = {
    classes: ['starwarsffg', 'themed', 'ffg-artwork-review'],
    position: {width: 790, height: 720},
    window: {resizable: true},
  };

  rows = [];
  selected = new Set();
  query = '';
  message = '';
  busy = false;

  async _renderHTML() {
    this.root ??= element('section', {className: 'ffg-artwork-review-content'});
    this.renderContent();
    return this.root;
  }

  _replaceHTML(root, content) { content.replaceChildren(root); }

  renderContent() {
    const search = element('input', {type: 'search', value: this.query, placeholder: label('Filter'), disabled: this.busy});
    search.setAttribute('aria-label', label('Filter'));
    const refresh = element('button', {type: 'button', textContent: label('Refresh'), disabled: this.busy});
    const toggleAll = element('button', {type: 'button'});
    const apply = element('button', {type: 'button', textContent: label('Apply')});
    const choices = element('div', {className: 'ffg-artwork-review-rows'});
    const status = element('p', {className: 'ffg-artwork-review-status', textContent: this.message});
    status.setAttribute('role', 'status');
    this.root.replaceChildren(
      element('header', {}, search, refresh, toggleAll, apply),
      status,
      choices,
    );
    const cards = new Map();
    const searchKeys = new Map();
    let visibleRows = [];
    const allVisibleSelected = () => visibleRows.length > 0 && visibleRows.every(row => this.selected.has(row.uuid));
    const updateButtons = () => {
      toggleAll.textContent = label(allVisibleSelected() ? 'DeselectResults' : 'SelectResults');
      toggleAll.disabled = this.busy || !visibleRows.length;
      this.updateApplyButton(apply);
    };
    const drawList = () => {
      const term = normalize(this.query.trim());
      visibleRows = term ? this.rows.filter(row => {
        if (!searchKeys.has(row)) searchKeys.set(row, normalize([row.name, row.owner, row.packLabel].join(' ')));
        return searchKeys.get(row).includes(term);
      }) : this.rows;
      const visibleCards = visibleRows.map(row => {
        if (!cards.has(row)) cards.set(row, this.renderRow(row, updateButtons));
        return cards.get(row);
      });
      if (!visibleCards.length) visibleCards.push(element('p', {textContent: label(this.busy ? 'Loading' : 'Empty')}));
      choices.replaceChildren(...visibleCards);
      updateButtons();
    };
    search.addEventListener('input', () => {this.query = search.value; drawList();});
    toggleAll.addEventListener('click', () => {
      const select = !allVisibleSelected();
      for (const {uuid} of visibleRows) {
        if (select) this.selected.add(uuid);
        else this.selected.delete(uuid);
      }
      for (const checkbox of choices.querySelectorAll('input[type="checkbox"]')) checkbox.checked = select;
      updateButtons();
    });
    refresh.addEventListener('click', () => void this.refresh());
    apply.addEventListener('click', () => void this.applySelection());
    drawList();
  }

  renderRow(row, onChange) {
    const checkbox = element('input', {type: 'checkbox', checked: this.selected.has(row.uuid), disabled: this.busy});
    checkbox.addEventListener('change', () => {
      if (checkbox.checked) this.selected.add(row.uuid);
      else this.selected.delete(row.uuid);
      onChange();
    });
    const details = [row.owner, row.packLabel].filter(Boolean).join(' · ');
    return element('article', {className: 'ffg-artwork-review-row'},
      element('label', {}, checkbox, element('strong', {textContent: row.name})),
      element('p', {className: 'ffg-artwork-review-source', textContent: details}),
      element('div', {className: 'ffg-artwork-review-images'},
        preview(label('Current'), row.oldImage), preview(label('Proposed'), row.newImage)),
    );
  }

  updateApplyButton(button) {
    button.textContent = this.selected.size ? label('ApplyCount', {count: this.selected.size}) : label('Apply');
    button.disabled = this.busy || !this.selected.size;
  }

  beginUpdate(message = '') {
    this.busy = true;
    for (const control of this.root.querySelectorAll('button, input')) control.disabled = true;
    this.root.querySelector('.ffg-artwork-review-rows > p')?.remove();
    this.root.querySelector('.ffg-artwork-review-status').textContent = message;
  }

  async refresh() {
    if (this.busy || !game.user.isGM) return;
    this.beginUpdate(label('Loading'));
    try {
      this.rows = await compareArtwork();
      this.message = '';
      this.selected.clear();
    } catch (error) {
      this.message = label('Failed');
      console.error(error);
    } finally {
      this.busy = false;
      this.renderContent();
    }
  }

  async applySelection() {
    if (this.busy || !game.user.isGM) return;
    const selection = this.rows.filter(row => this.selected.has(row.uuid));
    if (!selection.length) return;
    this.beginUpdate();
    let updated = 0;
    for (const row of selection) {
      try {
        if (await applyArtwork(row)) updated++;
      } catch (error) {
        console.error(error);
      }
    }

    const result = label('Result', {count: updated});
    const skipped = selection.length - updated;
    const content = element('div', {}, element('p', {textContent: result}));
    if (skipped) content.append(element('p', {textContent: label('Skipped', {count: skipped})}));
    if (this.rendered) await this.close();
    try {
      await foundry.applications.api.DialogV2.prompt({
        window: {title: label('ResultTitle')},
        classes: ['starwarsffg', 'themed'],
        content,
        modal: true,
        rejectClose: false,
        ok: {label: 'APPLICATION.ACTIONS.Close'},
      });
    } catch (error) {
      console.error(error);
      ui.notifications.info(content.textContent);
    }
  }

  async close(options) {
    await super.close(options);
    if (activeReview === this) activeReview = null;
  }
}

let activeReview;
export async function openArtworkReview() {
  if (!game.user.isGM) return;
  if (activeReview) {
    if (activeReview.rendered) activeReview.bringToFront();
    return;
  }
  const {width, height} = ArtworkReview.DEFAULT_OPTIONS.position;
  const review = activeReview = new ArtworkReview({
    window: {title: label('Title')},
    position: {width: Math.min(width, innerWidth - 30), height: Math.min(height, innerHeight - 40)},
  });
  try {
    await review.render({force: true});
    if (activeReview === review) await review.refresh();
  } catch (error) {
    if (activeReview === review) activeReview = null;
    throw error;
  }
}
