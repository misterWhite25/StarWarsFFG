export function isCompendiumDocument(document) {
  return Boolean(document?.inCompendium || document?.pack || document?.parent?.pack);
}

/** Legacy getData methods communicate their preferred size by writing to position. */
export async function prepareLegacySheetContext(sheet, options, getData) {
  const previous = {width: sheet.position.width, height: sheet.position.height};
  try {
    const context = await getData.call(sheet, options);
    context.ffgCompendiumPreview = isCompendiumDocument(sheet.document);
    if (!sheet._ffgInitialSizeApplied) {
      const requested = {...options.position};
      const defaults = sheet.constructor.DEFAULT_OPTIONS.position;
      for (const key of ['width', 'height']) {
        if (requested[key] === undefined || requested[key] === defaults[key]) requested[key] = sheet.position[key];
      }
      options.position = requested;
      sheet._ffgInitialSizeApplied = true;
    }
    return context;
  } finally {
    for (const key of ['width', 'height']) {
      if (sheet.position[key] !== previous[key]) sheet.position[key] = previous[key];
    }
  }
}

export function revealSheetFrame(sheet, options) {
  if (!options.isFirstRender || !sheet.element?.classList.contains('ffg-sheet-pending')) return;
  sheet.setPosition(options.position ?? sheet.position);
  sheet.element.classList.remove('ffg-sheet-pending');
}

/** Foundry activates legacy tabs by toggling their class, including programmatic switches. */
export function renderPanelWhenActive(root, render) {
  if (!root || root.firstElementChild) return;
  const tab = root.closest('.tab[data-tab]');
  const load = async () => {
    if (!tab.classList.contains('active') || root.hasAttribute('aria-busy')) return;
    root.setAttribute('aria-busy', 'true');
    try {
      root.innerHTML = await render();
      observer.disconnect();
    } catch (error) {
      ui.notifications.error(error.message);
    } finally {
      root.removeAttribute('aria-busy');
    }
  };
  const observer = new MutationObserver(load);
  observer.observe(tab, {attributes: true, attributeFilter: ['class']});
  void load();
}

/** Foundry drops the action ID when converting controls to context entries.
 * Collect native and module controls once, then keep options between the groups. */
export function* sheetHeaderButtons(sheet, controls) {
  const options = [], system = [];
  sheet._ffgHeaderGroups = new Map();
  for (const control of controls) {
    if (!control.action?.startsWith('ffg')) {
      yield control;
      continue;
    }
    const isOptions = control.action === 'ffgSheetOptions';
    sheet._ffgHeaderGroups.set(control.label, isOptions ? 'ffg-sheet-options' : 'starwarsffg-header');
    if (isOptions) options.push(control);
    else system.push(control);
  }
  yield* options;
  yield* system;
}

export function* sheetHeaderEntries(sheet, entries) {
  for (const entry of entries) {
    yield {...entry, group: sheet._ffgHeaderGroups.get(entry.label) ?? entry.group ?? 'standard-header'};
  }
}
