import { SYSTEM_ID, SYSTEM_PATH } from "../system-id.mjs";
import {suggestTables} from './skill-reference-mapping.js';
import {adjacentPlacement} from './pilotage-core.js';
import {referenceMatchesLocale,skillDescriptor,skillDescription} from './skill-information.js';

const escapeText=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

async function openNeighbour(builder,title,html){
  await builder._skillInformationWindow?.close();
  const placement=adjacentPlacement(builder.element.getBoundingClientRect(),{width:window.innerWidth,height:window.innerHeight},{preferredWidth:640});
  if(placement.jetLeft!==undefined)builder.setPosition({left:placement.jetLeft});
  const content=document.createElement('div');
  content.innerHTML='<div class="ffg-skill-information-content"><style>.ffg-skill-information-window{max-height:calc(100dvh - 24px)}.ffg-skill-information-window .window-content{overflow:hidden;min-height:0;padding-top:8px}.ffg-skill-information-window .dialog-form{display:flex;flex-direction:column;flex:1;min-height:0;overflow:hidden}.ffg-skill-information-window .dialog-content{padding-top:0;flex:1;min-height:0;overflow-y:auto;scrollbar-gutter:stable}.ffg-skill-information-window .form-footer{flex-shrink:0}.ffg-skill-information-content>h2:first-of-type{margin-top:0;margin-bottom:12px}.ffg-skill-information-content table{width:100%;table-layout:auto;margin:6px 0 12px}.ffg-skill-information-content section[data-reference-id]{margin-top:12px;display:block}.ffg-skill-information-content section[data-reference-id] h4{margin:0 0 6px}.ffg-skill-information-content section[data-reference-id] p{margin:0 0 6px}.ffg-skill-information-content section[data-reference-id]>p:empty{display:none}.ffg-skill-information-content td,.ffg-skill-information-content th{white-space:normal;overflow-wrap:anywhere}.ffg-skill-information-content img{max-width:100%}.ffg-skill-information-content{font-family:inherit;color:inherit}.ffg-skill-information-content .skill-description-text p,.ffg-skill-information-content .skill-description-text li{text-align:justify}.ffg-skill-information-content h1,.ffg-skill-information-content h2,.ffg-skill-information-content h3,.ffg-skill-information-content h4{font-family:inherit;color:inherit;line-height:1.3}.ffg-skill-information-content h1{font-size:20px}.ffg-skill-information-content h2{font-size:18px}.ffg-skill-information-content h3{font-size:16px}.ffg-skill-information-content h4{font-size:14px}.ffg-skill-information-content section{margin-top:18px}.ffg-skill-information-content .skill-description-source{font-size:12px;opacity:.85}</style>'+html+'</div>';
  const app=new foundry.applications.api.DialogV2({classes:['starwarsffg','themed','ffg-skill-information-window'],window:{title,resizable:true},position:{left:placement.left,top:placement.top,width:placement.width},content,buttons:[{action:'close',label:game.i18n.localize("SWFFG.UI.SkillInfo.CloseInformation")}]});
  builder._skillInformationWindow=app;
  await app.render({force:true});
  const bounds=app.element.getBoundingClientRect();
  app.setPosition({left:placement.left,top:Math.max(12,Math.min(placement.top,window.innerHeight-Math.min(bounds.height,window.innerHeight-24)-12)),height:Math.min(bounds.height,window.innerHeight-24)});
  const showDescription=()=>{for(const element of app.element.querySelectorAll('.window-content,.dialog-content,.dialog-form'))element.scrollTop=0;};
  showDescription();requestAnimationFrame(showDescription);
}

export function skillCompendiumRequirement(modules=game.modules){
  const candidates=[modules?.get('swffg-compendium-bilingual-steelers-core_rule'),modules?.get('swffg-compendium-bilingual')];
  const module=candidates.find(m=>m?.active===true)??candidates.find(Boolean);
  if(!module)return game.i18n.localize("SWFFG.UI.SkillInfo.InstallSkillCompendium");
  if(module.active!==true)return game.i18n.localize("SWFFG.UI.SkillInfo.EnableSkillCompendium");
  return null;
}

export async function openSkillInformation(builder){
  const skill=skillDescriptor(builder);if(!skill)return;
  const requirement=skillCompendiumRequirement();
  if(requirement)return openNeighbour(builder,game.i18n.format("SWFFG.UI.SkillInfo.SkillInformationTitle",{name:skill.label}),`<h2>${escapeText(skill.label)}</h2><h3>${game.i18n.localize("SWFFG.UI.SkillInfo.CompendiumRequired")}</h3><p role="status">${escapeText(requirement)}</p>`);
  const html = `<h2>${escapeText(skill.label)}</h2>${await skillDescriptionHTML(skill)}`;
  return openNeighbour(builder,game.i18n.format("SWFFG.UI.SkillInfo.SkillInformationTitle",{name:skill.label}),html);
}

export async function skillDescriptionHTML(skill) {
  const description = await skillDescription(skill);
  const html = await foundry.applications.ux.TextEditor.enrichHTML(description.html, {secrets:description.secrets === true});
  return `<div class="skill-description-text">${html}</div>${description.source ? `<p class="skill-description-source">${escapeText(description.source)}</p>` : ''}`;
}

function skillTableIds(skill, {scale, improvised, silhouetteDifference} = {}) {
  return new Set(suggestTables(skill.key, {scale, criticalTreatment:skill.key === 'Medicine',
    concealment:scale === 'personal', improvised, silhouetteDifference}).map(row => row.id));
}

export function hasSkillReferenceTables(builder){
  const skill=skillDescriptor(builder);if(!skill)return false;
  if(skillTableIds(skill, {scale:builder.roll.combatMode}).size)return true;
  return Array.from(game.journal??[]).some(journal=>journal.testUserPermission(game.user,'OBSERVER')&&Array.from(journal.pages).some(page=>{
    if(page.type!=='text'||!page.testUserPermission(game.user,'OBSERVER')||!referenceMatchesLocale(journal,page))return false;
    const linked=page.getFlag(SYSTEM_ID,'skillKeys')??[];
    return (Array.isArray(linked)?linked:[linked]).some(key=>key===skill.key||key===skill.label);
  }));
}

export async function skillReferenceHTML(skill, {scale, improvised, silhouetteDifference, collapsible = false, includeCombatSpending = true} = {}) {
  const ids = skillTableIds(skill, {scale, improvised, silhouetteDifference});
  const spendingIds = ['6-2', '6-3'];
  if (!includeCombatSpending) for (const id of spendingIds) ids.delete(id);
  const pages = (await referencePages(skill, ids)).filter(page =>
    includeCombatSpending || !spendingIds.includes(page.name.split(' · ')[0]));
  if (!pages.length) return `<p>${game.i18n.localize("SWFFG.UI.SkillInfo.NoSkillReference")}</p>`;
  const order = [...ids];
  pages.sort((a,b) => order.indexOf(a.name.split(' · ')[0])-order.indexOf(b.name.split(' · ')[0]));
  const sections = await Promise.all(pages.map(async page => {
    const id = escapeText(page.name.split(' · ')[0]);
    const title = escapeText(page.name);
    const html = await foundry.applications.ux.TextEditor.enrichHTML(page.text.content, {secrets:page.isOwner});
    const content = collapsible ? `<details><summary>${title}</summary>${html}</details>` : `<h4>${title}</h4>${html}`;
    return `<section data-reference-id="${id}">${content}</section>`;
  }));
  return sections.join('');
}

export async function openSkillReferences(builder){
  const skill=skillDescriptor(builder);if(!skill)return;
  const title=game.i18n.format("SWFFG.UI.SkillInfo.SkillReferenceTitle",{name:skill.label});
  const heading=`<h2>${escapeText(skill.label)}</h2>`;
  const requirement=skillCompendiumRequirement();
  if(requirement)return openNeighbour(builder,title,`${heading}<h3>${game.i18n.localize("SWFFG.UI.SkillInfo.CompendiumRequired")}</h3><p role="status">${escapeText(requirement)}</p>`);
  return openNeighbour(builder,title,heading + await skillReferenceHTML(skill, {scale:builder.roll.combatMode}));
}

export function renderSkillInformation(builder, html) {
  const root=html[0];if(!root?.ownerDocument)return; root.querySelector('.ffg-skill-information-control')?.remove();
  if(!skillDescriptor(builder))return;
  const section=document.createElement('div');section.className='ffg-skill-information-control';
  const hasTables=hasSkillReferenceTables(builder);
  section.style.cssText='display:flex;align-items:center;gap:4px;flex:0 0 auto;margin-right:4px';
  const addButton=(label,className,icon,open)=>{
    const button=document.createElement('button');button.type='button';button.className=className;
    button.classList.add('header-control','icon', 'fa-solid',icon);button.style.cssText='width:24px;height:24px;min-height:0;padding:0;background:transparent;border:0;color:inherit';button.setAttribute('aria-label',label);button.setAttribute('data-tooltip',label);
    button.addEventListener('click',async event=>{event.preventDefault();event.stopPropagation();button.disabled=true;try{await open(builder);}catch(error){ui.notifications.error(error.message);}finally{button.disabled=false;}});
    section.append(button);
  };
  addButton(game.i18n.localize("SWFFG.UI.SkillInfo.SkillInformation"),'ffg-skill-information-button','fa-circle-info',openSkillInformation);
  if(hasTables)addButton(game.i18n.localize("SWFFG.UI.SkillInfo.ReferenceTables"),'ffg-skill-references-button','fa-table',openSkillReferences);
  root.querySelector('.window-title')?.after(section);
}


const bundledReferences=new Map();
async function referencePages(skill,ids){
  const pages=[],seen=new Set();
  const addJournal=journal=>{
    if(!journal?.testUserPermission(game.user,'OBSERVER'))return;
    for(const page of journal.pages){
      if(page.type!=='text'||!page.testUserPermission(game.user,'OBSERVER')||!referenceMatchesLocale(journal,page))continue;
      const linked=page.getFlag(SYSTEM_ID,'skillKeys')??[];
      const explicit=(Array.isArray(linked)?linked:[linked]).some(key=>key===skill.key||key===skill.label);
      const number=page.name.split(' · ')[0];
      const knownBook=journal.flags?.['swffg-reference-tables-fr']||journal.getFlag(SYSTEM_ID,'referenceTables')||/tables? de combat et soins|combat and healing tables/i.test(journal.name);
      if(explicit||(knownBook&&ids.has(number))){
        const identity=knownBook&&ids.has(number)?number:page.uuid;
        if(!seen.has(identity)){pages.push(page);seen.add(identity);}
      }
    }
  };
  for(const journal of game.journal)addJournal(journal);
  for(const collection of ['swffg-compendium-bilingual-steelers-core_rule.en-references-steelers','swffg-compendium-bilingual.en-references-steelers','swffg-reference-tables-fr.references']){
  const pack=game.packs.get(collection);
  if(pack?.visible&&[...ids].some(id=>!seen.has(id))){
    const index=await pack.getIndex();
    const entry=index.find(entry=>/tables? de combat et soins|combat and healing tables/i.test(entry.name));
    if(entry)addJournal(await pack.getDocument(entry._id));
  }
  }
  if([...ids].some(id=>!seen.has(id))){
    const language=game.i18n.lang==="fr"?"fr":"en";
    if(!bundledReferences.has(language)){
      const request=fetch(foundry.utils.getRoute(`${SYSTEM_PATH}/data/skill-references-${language}.json`)).then(response=>{
        if(!response.ok)throw Error(game.i18n.localize("SWFFG.UI.SkillInfo.SkillReferencesUnavailable"));
        return response.json().then(journal => {
          for (const page of journal.pages) {
            if (page.text?.content) page.text.content = page.text.content.replaceAll("{systemPath}", SYSTEM_PATH);
          }
          return journal;
        });
      }).catch(error=>{bundledReferences.delete(language);throw error;});
      bundledReferences.set(language,request);
    }
    const journal=await bundledReferences.get(language);
    for(const page of journal.pages){const number=page.name.split(' · ')[0];if(ids.has(number)&&!seen.has(number)){pages.push({...page,isOwner:false});seen.add(number);}}
  }
  return pages;
}
