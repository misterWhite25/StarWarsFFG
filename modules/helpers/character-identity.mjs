/** Keep the sheet's edit toggle as the single authority for identity changes. */
export function canEditIdentity(sheet) {
  return Boolean(sheet._manualEditMode && sheet.isEditable && sheet.actor.isOwner && !sheet.actor.pack);
}

function showIdentityList(sheet, list, items) {
  const title = game.i18n.localize(list.dataset.identityList);
  const content = document.createElement("div");
  const entries = content.appendChild(document.createElement("ul"));
  entries.className = "ffg-identity-list";
  for (const pill of items) {
    const item = sheet.actor.items.get(pill.dataset.itemId);
    if (!item) continue;
    const row = entries.appendChild(document.createElement("li"));
    row.dataset.itemId = item.id;
    const open = row.appendChild(document.createElement("button"));
    open.type = "button";
    open.className = "identity-open";
    open.textContent = item.name;
    if (canEditIdentity(sheet)) {
      const remove = row.appendChild(document.createElement("button"));
      remove.type = "button";
      remove.className = "identity-remove";
      remove.textContent = "×";
      remove.title = game.i18n.format("SWFFG.UI.Actor.RemoveIdentity", {name: item.name});
      remove.setAttribute("aria-label", remove.title);
    }
  }
  return foundry.applications.api.DialogV2.wait({
    classes: ["starwarsffg", "themed", "ffg-identity-dialog"],
    window: {title: title + " - " + sheet.actor.name},
    modal: true,
    position: {width: 440},
    content,
    render: (_event, dialog) => {
      dialog.element.querySelector(".ffg-identity-list").onclick = async event => {
        const button = event.target.closest("button");
        if (!button) return;
        const id = button.closest("li").dataset.itemId;
        const item = sheet.actor.items.get(id);
        const remove = button.classList.contains("identity-remove");
        await dialog.close();
        if (!item || !sheet.rendered || !list.isConnected) return;
        if (remove) {
          // Reuse the sheet's guarded deletion, even when this pill is hidden.
          if (canEditIdentity(sheet)) items.find(pill => pill.dataset.itemId === id)?.querySelector(".item-delete")?.click();
        } else await item.sheet.render(true);
      };
    },
    buttons: [{action: "close", type: "button", label: game.i18n.localize("SWFFG.ButtonClose")}],
  });
}

function setupList(sheet, list) {
  const items = [...list.querySelectorAll(".item")];
  const more = list.ownerDocument.createElement("button");
  more.type = "button";
  more.className = "ffg-identity-more";
  more.hidden = true;
  more.setAttribute("aria-haspopup", "dialog");
  more.title = game.i18n.format("SWFFG.UI.Actor.ViewIdentity", {
    group: game.i18n.localize(list.dataset.identityList), count: items.length,
  });
  more.setAttribute("aria-label", more.title);
  more.onclick = () => showIdentityList(sheet, list, items);
  list.append(more);

  return () => {
    if (!list.clientWidth) return;
    more.hidden = true;
    for (const item of items) item.hidden = false;
    if (list.scrollWidth <= list.clientWidth) return;

    // Reserve room for the disclosure, then keep as many whole names as fit.
    more.hidden = false;
    more.textContent = "+" + items.length;
    const gap = parseFloat(list.ownerDocument.defaultView.getComputedStyle(list).columnGap) || 0;
    let available = list.clientWidth - more.offsetWidth;
    const widths = items.map(item => item.offsetWidth);
    let shown = 0;
    while (shown < widths.length && widths[shown] + gap <= available) {
      available -= widths[shown++] + gap;
    }
    for (const item of items.slice(shown)) item.hidden = true;
    more.textContent = shown ? "+" + (items.length - shown)
      : game.i18n.format("SWFFG.UI.Actor.ViewAll", {count: items.length});
  };
}

export function observeIdentityLists(sheet) {
  const lists = sheet.element.querySelectorAll(".ffg-character-identity [data-identity-list]:has(.item)");
  if (!lists.length) return;
  const layouts = new Map();
  const observer = new ResizeObserver(entries => {
    for (const {target} of entries) layouts.get(target)();
  });
  for (const list of lists) {
    const fit = setupList(sheet, list);
    layouts.set(list, fit);
    observer.observe(list);
    fit();
  }
  return observer;
}
