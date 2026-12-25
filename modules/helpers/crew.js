import { SYSTEM_ID, SYSTEM_PATH } from "../system-id.mjs";
import {resolveCrewActor} from './integrated-crew.mjs';
import {crewRoleDefinitions,crewRoleDefinition} from './crew-role-definitions.mjs';
import {malfunctionNavigation} from './vehicle-malfunction-engine.js';
import {assignArmedCrew,isGunner,parseCrewSelections,crewWeaponChoices} from './crew-gunners.mjs';
import {editVehicleCrew} from './crew-assignments.mjs';
const { DialogV2 } = foundry.applications.api;
import DiceHelpers, {get_dice_pool} from "./dice-helpers.js";
import {DicePoolFFG} from "../dice/pool.js";

/**
 * Capture a drag-and-drop event (used to capture adding crew members via a flag)
 * @param args - actor receiving the event, actor being dropped onto the recipient, ID of the actor being dropped on
 * @returns args - the input args (unmodified)
 */
export async function register_crew(...args) {
    
    // check if this is an actor being dragged onto a vehicle
    let vehicle_actor;
    if (args[1].token) {
      // this is a token, not a real actor
      vehicle_actor = args[1].token?.actor;
    } else {
      vehicle_actor = args[0];
    }
    if (vehicle_actor?.type !== 'vehicle' || args[2].type !== 'Actor') {
        // the target is not a vehicle or the actor being dragged onto it is a vehicle
        
        return args;
    }
    let drag_actor = null;
    if (Object.hasOwn(args[2], 'uuid')) {
        drag_actor = game.actors.get(args[2].uuid.split('.').pop());
    } else {
        drag_actor = game.actors.get(args[2].id);
    }
    if (!drag_actor || drag_actor.type === 'vehicle') {
      
      return args;
    }

    // prompt the user to select roles
    await selectRoles(vehicle_actor, drag_actor.id);
    return args;
}

/**
 * Remove a crew member + role pair from an actor
 * @param vehicle_actor actor object of the vehicle receiving the crew change
 * @param crew_member actor ID of the crew being changed
 * @param crew_role role of the crew to remove
 */
export function deregister_crew(vehicle_actor, crew_member, crew_role) {
    
    return editVehicleCrew(vehicle_actor, crew => crew.filter(entry =>
      entry.actor_id !== crew_member || entry.role !== crew_role));
}

/**
 *
 * @param vehicle_actor actor object of the vehicle receiving the crew change
 * @param crew_member actor ID of the crew being changed
 * @param old_crew_role old role of the crew member
 * @param new_crew_role new role of the crew member
 */
export async function change_role(vehicle_actor, crew_member, old_crew_role, new_crew_role) {
  return editVehicleCrew(vehicle_actor, async crew => {
    if (!crew.some(e => e.actor_id === crew_member && e.role === old_crew_role)) return null;
    if (crew.some(e => e.actor_id === crew_member && e.role === new_crew_role)) {
      ui.notifications.warn(game.i18n.localize("SWFFG.Crew.Role.Duplicate"));
      return null;
    }
    const member = resolveCrewActor(crew_member);
    if (!member) return null;
    const roles = crew.filter(e => e.actor_id === crew_member).map(e => e.role === old_crew_role ? new_crew_role : e.role);
    const link = crew.find(e => e.actor_id === crew_member)?.link ?? null;
    return await assignArmedCrew(vehicle_actor, crew, member, roles, link);
  });
}

/**
 * Set the roles of a crew member on a vehicle to a new array of roles (deleting any not in the new array)
 * @param vehicle_actor - actor object of the vehicle receiving the crew change
 * @param crew_member_id - actor ID of the crew member being changed
 * @param new_crew_roles - array of new roles for the crew member
 * @returns {Promise<void>}
 */
export async function updateRoles(vehicle_actor, crew_member_id, new_crew_roles) {
  const gunnerRole = (vehicle_actor.getFlag(SYSTEM_ID,'crew')??[]).find(entry=>entry.actor_id===crew_member_id&&isGunner(entry.role))?.role ?? 'Gunner';
  const selection = parseCrewSelections(new_crew_roles, gunnerRole);
  if (!selection.valid) {ui.notifications.warn(game.i18n.localize('SWFFG.Crew.WeaponAssignment.OneWeapon'));return;}
  const roles = selection.roles;
  return editVehicleCrew(vehicle_actor, async crew => {
    const member = resolveCrewActor(crew_member_id);
    if (!member) return null;
    const link = await foundry.applications.ux.TextEditor.enrichHTML(member.link) || null;
    return await assignArmedCrew(vehicle_actor, crew, member, roles, link, {weaponId:selection.weaponId});
  });
}

/**
 * Create a string representation of a skill check for a crew member in a particular role on a vehicle
 * @param vehicle Vehicle document or world actor ID
 * @param crewMember Crew actor or its ID
 * @param crewRole Assigned role name
 * @param preparedRole Optional role definition already resolved for this sheet render
 * @returns {string|boolean} HTML preview, or false for roles without a skill check
 */
export function build_crew_roll(vehicle, crewMember, crewRole, preparedRole) {
  const ship = typeof vehicle === 'string' ? game.actors.get(vehicle) : vehicle;
  const actor = resolveCrewActor(crewMember, ship);
  if (!actor) return false;
  const role = preparedRole ?? crewRoleDefinition(ship, crewRole);
  if (role?.kind === 'pilot' || role?.kind === 'copilot') return buildPilotRoll(ship, actor).renderPreview().innerHTML;
  if (!role?.role_skill || role.kind === 'initiative') return false;
  const startingPool = {difficulty: 0};
  if (role.use_handling) {
    const handling = ship?.system?.stats?.handling?.value;
    if (handling > 0) startingPool.boost = handling;
    if (handling < 0) startingPool.setback = -handling;
  }
  return get_dice_pool(actor, role.role_skill, new DicePoolFFG(startingPool)).renderPreview().innerHTML;
}

/** Dangerous terrain: current speed versus half silhouette (rounded up).
 * Specific actions can override this default difficulty in the roll dialog.
 */
export function getPilotDifficulty(vehicle) {
  const count = value => Math.max(0, Math.floor(Number(value) || 0));
  const speed = count(vehicle?.system?.stats?.speed?.value);
  const silhouette = Math.ceil(count(vehicle?.system?.stats?.silhouette?.value) / 2);
  const challenge = Math.min(speed, silhouette);
  return {difficulty: Math.max(speed, silhouette) - challenge, challenge};
}

/**
 * Build the dice pool for the built-in piloting check, which automatically resolves the correct piloting skill
 * @param vehicle_id - the vehicle actor object
 * @param pilot_id - the actor ID of the pilot
 * @param difficulty - the difficulty of the check (omit to calculate from current speed and silhouette)
 * @returns {Promise<Window.DicePoolFFG>}
 */
export function buildPilotRoll(vehicle_id, pilot_id, difficulty) {
  const vehicle = typeof vehicle_id === "string" ? game.actors.get(vehicle_id) : vehicle_id;
  const starting_pool = difficulty === undefined
    ? getPilotDifficulty(vehicle)
    : {difficulty};
  const skillTheme = game.settings.get(SYSTEM_ID, "skilltheme");

  // add modifiers from the vehicle handling
  const handling = vehicle?.system?.stats?.handling?.value;
  if (handling > 0) {
    starting_pool['boost'] = handling;
  } else if (handling < 0) {
    starting_pool['setback'] = handling * -1;
  }

  // create the dice pool
  let pool = new DicePoolFFG(starting_pool);

  // determine if the vehicle is land or space
  let skill;
  if (vehicle?.system?.spaceShip) {
    if (skillTheme === "starwars") {
      skill = "Piloting: Space";
    } else {
      skill = "Piloting";
    }
  } else {
    if (skillTheme === "starwars") {
      skill = "Piloting: Planetary";
    } else {
      skill = "Driving";
    }
  }

  // update the pool with actor information
  pool = get_dice_pool(pilot_id, skill, pool);
  pool.upgradeDifficulty(malfunctionNavigation(vehicle).pilotUpgrade);
  return pool;
}

/**
 * Create the dice pool and dialog window for the built-in piloting check
 * @param vehicle - the vehicle actor object
 * @param pilot_id - the actor ID of the pilot
 * @returns {Promise<void>}
 */
export async function handlePilotCheck(vehicle, pilot_id, role = "Pilot") {
  const crewSheet = resolveCrewActor(pilot_id)?.sheet;
  if (!crewSheet) {
    ui.notifications.warn(game.i18n.localize("SWFFG.Crew.Actor.Removed"));
    return;
  }
  const pool = await buildPilotRoll(vehicle, pilot_id);
  const data=await crewSheet.getData();data.document=resolveCrewActor(pilot_id,vehicle);data.documentUuid=data.document.uuid;

  // create chat card data
  const card_data = {
    "crew": {
      "name": vehicle.name,
      "img": vehicle.img,
      "crew_card": true,
      "role": role,
    }
  };

  // determine if the vehicle is land or space
  let skill;
  if (vehicle?.system?.spaceShip) {
    skill = "Piloting: Space";
  } else {
    skill = "Piloting: Planetary";
  }

  // open the roll dialog (skill name is already localized)
  await DiceHelpers.displayRollDialog(
    data,
    pool,
    `${game.i18n.localize("SWFFG.Rolling")} ${skill}`,
    skill,
    card_data
  );
}

export async function selectRoles(vehicle, crew_member_id) {
  const crew_member = resolveCrewActor(crew_member_id);
  const registeredRoles = crewRoleDefinitions(vehicle);
  const vehicleRoles = vehicle.getFlag(SYSTEM_ID, 'crew') || [];

  const crewMemberRoles = vehicleRoles.filter(role => role.actor_id === crew_member_id);
  const weapons = crewWeaponChoices(vehicleRoles, vehicle.items, crew_member_id).map(w => ({...w,label:game.i18n.localize('SWFFG.Crew.WeaponAssignment.Gunner')+' - '+w.name+' ('+(w.occupant ? game.i18n.format('SWFFG.Crew.WeaponAssignment.Occupied',{name:w.occupant}) : game.i18n.localize('SWFFG.Crew.WeaponAssignment.Free'))+')'}));
  const rolesInUse = crewMemberRoles.filter(r => !isGunner(r.role)).map(r => {const kind=crewRoleDefinition(vehicle,r.role)?.kind;return kind==='pilot'?'Pilot':kind==='copilot'?'Co-Pilot':r.role;}).concat(weapons.filter(w => w.selected).map(w => w.value));

  const content = await foundry.applications.handlebars.renderTemplate(
    `${SYSTEM_PATH}/templates/dialogs/ffg-crew-change.html`,
    {
      actor: crew_member,
      roles: registeredRoles.filter(role => !['pilot','copilot','gunner'].includes(role.kind) && (role.kind !== 'initiative' || vehicleRoles.some(entry=>entry.role===role.role_name))),
      weapons,
      rolesInUse: rolesInUse,
    }
  );

  const trustedContent = document.createElement("div");
  trustedContent.innerHTML = content;
  await DialogV2.prompt({
    window: {title: game.i18n.localize("SWFFG.Crew.Title")},
    content: trustedContent,
    ok: {
      label: game.i18n.localize("SWFFG.Crew.Role.Update"),
      callback: async (_event, _button, dialog) => {
        if (!vehicle.isOwner || !vehicle.verifyEditModeIsNotEnabled()) return;
        const newRoles = $(dialog.element).find('[name="select-many-things"]').val();
        await updateRoles(vehicle, crew_member_id, newRoles);
      },
    },
  });
}

/** Optional weapon station restrictions. No selected station preserves legacy access. */
export function hasWeaponCrewAccess(weapon) {
  const access = weapon?.flags?.[SYSTEM_ID]?.weaponCrew;
  return ["pilot", "copilot", "gunner"].some(key => access?.[key] === true);
}

export function canCrewUseWeapon(weapon, role) {
  if (!hasWeaponCrewAccess(weapon)) return true;
  const normalized = String(role ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z]/g, "");
  const key = {pilot:"pilot", pilote:"pilot", copilot:"copilot", copilote:"copilot", gunner:"gunner", artilleur:"gunner"}[normalized];
  return Boolean(key && weapon.flags[SYSTEM_ID].weaponCrew[key] === true);
}

export function weaponCrewCandidates(weapon, crew = [], skillRoles = [], navigation) {
  const shipState = navigation ?? (weapon.parent?.type === 'vehicle' ? malfunctionNavigation(weapon.parent) : null);
  if (shipState?.disabledWeapons.includes(weapon.id)) return [];
  const restricted = hasWeaponCrewAccess(weapon);
  const seen = new Set();
  return crew.filter(member => {
    if (isGunner(member.role) && (restricted || member.weapon_id) &&
      (!weapon.flags?.[SYSTEM_ID]?.weaponCrew?.gunner || member.weapon_id !== (weapon.id ?? weapon._id))) return false;
    const allowed = restricted ? canCrewUseWeapon(weapon, member.role)
      : /^(gunner|artilleur)$/i.test(String(member.role).trim()) || skillRoles.some(role => role.role_name === member.role);
    if (!allowed || seen.has(member.actor_id)) return false;
    seen.add(member.actor_id);
    return true;
  });
}

/** Resolve station access identically from the crew row and from the weapon row. */
export function crewStationWeapons(vehicle, member, registeredRoles = [], navigation = malfunctionNavigation(vehicle)) {
  return vehicle.items.filter(weapon => weapon.type === "shipweapon" &&
    weaponCrewCandidates(weapon, [member], registeredRoles.filter(role =>
      role.role_skill === weapon.system?.skill?.value), navigation).length > 0);
}
