import { observeTreeConnections } from './book-tree-presentation.js';
export { observeBookTree } from './book-tree-presentation.js';
import { enrichTreeDescriptions } from './sheet-text-cache.mjs';
export { prepareBookTalents } from './talent-tree-presentation.js';

export const TREE_NODE_WIDTHS = {single: 1, double: 2, triple: 3, full: 4};

export async function prepareBookForceUpgrades(item, upgrades) {
  for (const [key, upgrade] of Object.entries(upgrades)) {
    const index = Number(key.slice('upgrade'.length));
    const column = index % 4;
    const span = Math.min(TREE_NODE_WIDTHS[upgrade.size] ?? 1, 4 - column);
    upgrade.bookColumn = column + 1;
    upgrade.bookRow = Math.floor(index / 4) + 2;
    upgrade.sizeInt = span;
    upgrade.topLinks = Array.from({length: span}, (_, offset) => ({
      number: offset + 1,
      active: upgrade[`links-top-${offset + 1}`],
    }));
  }
  await enrichTreeDescriptions(item, Object.values(upgrades));
}

export function observeForceTree(grid) {
  const base = grid.querySelector('.ffg-force-base');
  const upgrades = Array.from(grid.querySelectorAll('.force-power:not(.talent-hidden)'), node => ({
    node,
    index: Number(node.dataset.upgradeKey.slice('upgrade'.length)),
    width: Number(node.dataset.span),
    top: (node.dataset.topLinks.match(/\d+/g) ?? []).map(number => Number(number) - 1),
    right: node.dataset.linkRight === 'true',
  }));
  const occupied = new Map();
  for (const upgrade of upgrades) {
    for (let offset = 0; offset < upgrade.width; offset++) occupied.set(upgrade.index + offset, upgrade.node);
  }
  // Older powers without explicit links to the base open their first row.
  const implicitRoots = !upgrades.some(upgrade => upgrade.index < 4 && upgrade.top.length);
  return observeTreeConnections(grid, [base, ...upgrades.map(upgrade => upgrade.node)], (bounds, rectangles, appendPath) => {
    const baseBounds = rectangles.get(base);
    const gap = parseFloat(getComputedStyle(grid).columnGap);
    for (const {node, index, width, top, right} of upgrades) {
      const current = rectangles.get(node);
      const trackOffset = (current.width + gap) / width;
      const firstTrackCenter = (trackOffset - gap) / 2;
      const offsets = index < 4 && implicitRoots ? [0] : top;
      for (const offset of offsets) {
        const above = index < 4 ? baseBounds : rectangles.get(occupied.get(index - 4 + offset));
        if (!above) continue;
        const x = current.left - bounds.left + firstTrackCenter + offset * trackOffset;
        appendPath(`M ${x} ${above.bottom - bounds.top} V ${current.top - bounds.top}`);
      }
      if (right && index % 4 + width < 4) {
        const adjacent = rectangles.get(occupied.get(index + width));
        if (!adjacent) continue;
        const y = current.top + 22 - bounds.top;
        appendPath(`M ${current.right - bounds.left} ${y} H ${adjacent.left - bounds.left}`);
      }
    }
  });
}

