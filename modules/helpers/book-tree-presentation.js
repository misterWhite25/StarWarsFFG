import { SYSTEM_ID, SYSTEM_PATH } from "../system-id.mjs";
const norm=v=>String(v??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'');
let registryPromise;
export async function loadBookTreeRegistry(){return registryPromise??=fetch(`${SYSTEM_PATH}/assets/data/specialization-presentation.json`).then(r=>{if(!r.ok)throw Error('Missing specialization presentation registry');return r.json();}).catch(error=>{registryPromise=null;console.warn('Star Wars FFG |',error);return {specializations:[]};});}
export function resolveBookTree(item,registry){const rows=registry.specializations??[],key=item.flags?.['swffg-compendium-bilingual']?.key,source=item._stats?.compendiumSource??item.flags?.core?.sourceId??item.flags?.[SYSTEM_ID]?.ffgUuid??'',id=source.split('.').at(-1);return rows.find(r=>key&&r.key===key)||rows.find(r=>r.id===item._id||r.id===id)||((matches)=>matches.length===1?matches[0]:undefined)(rows.filter(r=>Object.values(r.names).some(name=>norm(name)===norm(item.name))));}
export function bookActivation(talent){const raw=String(talent.activation?.value??talent.activation??talent.activationLabel??'');const passive=/passive|passif/i.test(raw),active=!passive&&/active|actif|maneuver|incidental|action|manœuvre|broutille/i.test(raw);return {kind:passive?'passive':active?'active':'unknown',label:game.i18n.localize(passive?'SWFFG.UI.Interface.BookTreePresentation.Passive':active?'SWFFG.UI.Interface.BookTreePresentation.Active':'SWFFG.UI.Interface.BookTreePresentation.ActivationUnspecified')};}
export function bookTreeContext(item,registry,{lang='fr',skills={},localize=v=>v}={}){
 const locale=lang==='fr'?'fr':'en',record=resolveBookTree(item,registry),name=record?.names?.[locale]??item.name;
 const labelSkill=key=>{const skill=skills[key]??Object.values(skills).find(s=>norm(s.value)===norm(key));return skill?.label?localize(skill.label):key;};
 const valid=values=>[...new Set(values.filter(v=>v&&v!=='(none)'))].map(labelSkill).join(', ');
 const parents=(record?.careers??[]).map(c=>({name:c.names[locale]??c.names.en,skills:valid(c.skills)}));
 const stored=Object.values(item.system?.careerSkills??{}),bonus=valid(stored.length?stored:record?.bonusSkills??[]);
 return {name,career:parents.map(p=>p.name).join(' / ')||(record?.universal?(game.i18n.localize("SWFFG.UI.Interface.BookTreePresentation.UniversalSpecialization")):(game.i18n.localize("SWFFG.UI.Interface.BookTreePresentation.Specialization"))),parents,careerSkills:parents.map(p=>parents.length>1?`${p.name} : ${p.skills}`:p.skills).join(' · ')||(game.i18n.localize("SWFFG.UI.Interface.BookTreePresentation.NoCareerLinkedInTheData")),bonusSkills:bonus||(game.i18n.localize("SWFFG.UI.Interface.BookTreePresentation.NoSkillsSpecified")),careerSkillsLabel:game.i18n.localize("SWFFG.UI.Interface.BookTreePresentation.CareerSkills"),bonusSkillsLabel:game.i18n.localize("SWFFG.UI.Interface.BookTreePresentation.BonusCareerSkills"),passiveLabel:game.i18n.localize("SWFFG.UI.Interface.BookTreePresentation.Passive"),activeLabel:game.i18n.localize("SWFFG.UI.Interface.BookTreePresentation.Active"),presentationLabel:game.i18n.localize("SWFFG.UI.Interface.BookTreePresentation.Overview"),illustration:item.img||record?.img,hasIllustration:Boolean((item.img||record?.img)&&!String(item.img||record?.img).endsWith('item-bag.svg'))};
}
export function observeTreeConnections(grid, cards, drawConnections) {
  const namespace = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(namespace, 'svg');
  svg.classList.add('ffg-book-connections');
  svg.setAttribute('aria-hidden', 'true');
  grid.querySelector(':scope > .ffg-book-connections')?.remove();
  grid.prepend(svg);

  const headers = cards.map(node => node.querySelector('.talent-header')).filter(Boolean);
  let previousPaths = [];
  const draw = () => {
    const bounds = grid.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return;

    // Measure the whole grid before changing styles or SVG to avoid repeated layouts.
    const rectangles = new Map(cards.map(node => [node, node.getBoundingClientRect()]));
    const headerWidths = headers.map(header => (header.getBoundingClientRect().height / 2) + 'px');
    const paths = [];
    drawConnections(bounds, rectangles, path => paths.push(path));

    headers.forEach((header, i) => {
      if (header.style.getPropertyValue('--ffg-arrow-half') !== headerWidths[i]) {
        header.style.setProperty('--ffg-arrow-half', headerWidths[i]);
      }
    });
    svg.setAttribute('width', String(bounds.width));
    svg.setAttribute('height', String(bounds.height));
    if (paths.length === previousPaths.length && paths.every((path, i) => path === previousPaths[i])) return;
    svg.replaceChildren(...paths.map(data => {
      const path = document.createElementNS(namespace, 'path');
      path.setAttribute('d', data);
      return path;
    }));
    previousPaths = paths;
  };
  const observer = new ResizeObserver(draw);
  observer.observe(grid);
  for (const node of cards) observer.observe(node);
  draw();
  return observer;
}

export function observeBookTree(grid) {
  const nodes = new Map(Array.from(grid.querySelectorAll('.specialization-talent'), node =>
    [Number((node.dataset.talentKey ?? node.id).slice('talent'.length)), node]));
  return observeTreeConnections(grid, [...nodes.values()], (bounds, rectangles, appendPath) => {
    for (const [index, node] of nodes) {
      const current = rectangles.get(node);
      const above = node.dataset.linkTop === 'true' ? rectangles.get(nodes.get(index - 4)) : null;
      const right = node.dataset.linkRight === 'true' ? rectangles.get(nodes.get(index + 1)) : null;
      if (above) {
        const x = current.left + current.width / 2 - bounds.left;
        appendPath(`M ${x} ${current.top - bounds.top} L ${x} ${above.bottom - bounds.top}`);
      }
      if (right) {
        const x1 = current.right - bounds.left;
        const x2 = right.left - bounds.left;
        const y1 = current.top + 22 - bounds.top;
        const y2 = right.top + 22 - bounds.top;
        appendPath(`M ${x1} ${y1} H ${(x1 + x2) / 2} V ${y2} H ${x2}`);
      }
    }
  });
}

export function installBookTreeConnections(sheet) {
  sheet._bookTreeObserver?.disconnect();
  const grid = sheet.element.querySelector('.specialization-grid');
  sheet._bookTreeObserver = grid ? observeBookTree(grid) : null;
}
