const MAX_LEVEL = 100;
// Total XP needed to unlock each activity-based rank role, in ascending order
const PROGRESSION_ROLES = [
  { id: '720343753805660183', xp: 1150 }, // Beginner
  { id: '372178560254869504', xp: 4675 }, // Novice
  { id: '372163599130558466', xp: 11825 }, // Apprentice
  { id: '372179082634330112', xp: 42000 }, // Adept
  { id: '372179236842242048', xp: 101675 }, // Master
  { id: '423269295930343424', xp: 200850 }, // Guru
  { id: '434950614997401600', xp: 349525 }, // Sage
  { id: '811411225639518209', xp: 557700 }, // Elder
  { id: '811411331621191721', xp: 835375 }, // Luminary
  { id: '811411413573697556', xp: 1192550 } // Enlightened
];

const HIGHEST_ROLE_ID = PROGRESSION_ROLES.at(-1).id;

/**
 * Gets the total XP needed to unlock the next progression role
 * @param {number} xp The member's current XP
 * @returns {number|null} null if every role has been unlocked
 */
function getNextRoleXP(xp) {
  return PROGRESSION_ROLES.find((role) => xp < role.xp)?.xp ?? null;
}

/**
 * Gets the total XP needed to reach a level (scale based on Carl)
 * @param {number} level
 */
function getLevelXP(level) {
  return Math.round((5 / 6) * level * (2 * level ** 2 + 27 * level + 91));
}

/**
 * Gets the level for an amount of XP, from 0 to MAX_LEVEL
 * @param {number} xp Total XP
 */
function getLevel(xp) {
  let level = 0;
  while (level < MAX_LEVEL && xp >= getLevelXP(level + 1)) level++;
  return level;
}

module.exports = { PROGRESSION_ROLES, HIGHEST_ROLE_ID, getNextRoleXP, getLevelXP, getLevel };
