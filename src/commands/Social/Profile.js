const { Command, CommandOptionsRunTypeEnum } = require('@sapphire/framework');
const { AttachmentBuilder } = require('discord.js');
const { Tatsu } = require('tatsu');
const moment = require('moment');
const renderProfileCard = require('../../lib/profile/renderProfileCard');
const { HIGHEST_ROLE_ID, getNextRoleXP, getLevel } = require('../../lib/profile/progression');

const tatsu = new Tatsu(process.env.TATSU_KEY);
const TATSU_GUILD_ID = '370708369951948800';
const TATSU_TIMEOUT = 5000;

class Profile extends Command {
  constructor(context, options) {
    super(context, {
      ...options,
      name: 'profile',
      description: 'View your profile or another user\'s profile.',
      detailedDescription: {
        usage: '$command [user]'
      },
      runIn: [CommandOptionsRunTypeEnum.GuildAny],
      cooldownDelay: 8000
    });
  }

  registerApplicationCommands(registry) {
    registry.registerChatInputCommand((builder) =>
      builder
        .setName('profile')
        .setDescription('View your profile or another user\'s profile.')
        .addUserOption((option) =>
          option
            .setName('user')
            .setDescription('The user whose profile you want to view')
            .setRequired(false)
        )
    );
  }

  /**
   * Fetch a member's Tatsu rank. Returns null if they aren't on the leaderboard
   * @param {string} memberId
   */
  async getRanking(memberId) {
    let timer;
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('Request timed out')), TATSU_TIMEOUT);
    });

    try {
      return await Promise.race([tatsu.getMemberRanking(TATSU_GUILD_ID, memberId), timeout]);
    } catch (err) {
      this.container.logger.warn(`Couldn't get Tatsu ranking for ${memberId}: ${err.message ?? err.statusCode}`);
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Reformat birthdays - eg. 1 January instead of 1st January
   * @param {string|null} birthday
   */
  formatBirthday(birthday) {
    if (!birthday) return 'Not Set';
    return birthday.replace(/^(\d{1,2})(?:st|nd|rd|th) (\w+)$/, '$1 $2');
  }

  /**
   * Sends a member's profile card
   * @param {TextChannel|ChatInputCommandInteraction} channelOrInteraction Where to send the profile
   * @param {GuildMember} member
   */
  async profile(channelOrInteraction, member) {
    const { utils, models, logger } = this.container;

    try {
      const doc = await models.get('Profile').findById(member.id);
      if (!doc?.data) return await utils.sendError(channelOrInteraction, 'This user does not have a profile yet.');

      const { profile, economy, global_xp: storedXP } = doc.data;

      const ranking = await this.getRanking(member.id);
      const xp = ranking?.score ?? storedXP ?? 0;
      const hasHighestRole = member.roles.cache.has(HIGHEST_ROLE_ID);

      const card = await renderProfileCard({
        nickname: member.displayName,
        username: member.user.username,
        avatarURL: member.displayAvatarURL({ extension: 'png', forceStatic: true, size: 256 }),
        backgroundURL: profile.background,
        bio: profile.bio || 'No bio written.',
        birthday: this.formatBirthday(profile.birthday),
        joined: member.joinedAt ? moment(member.joinedAt).fromNow() : null,
        level: getLevel(xp),
        rank: ranking?.rank ?? null,
        credits: economy.bank ?? 0,
        xp,
        nextRoleXP: hasHighestRole ? null : getNextRoleXP(xp)
      });

      await utils.sendMessage(channelOrInteraction, {
        files: [new AttachmentBuilder(card, { name: 'profile.png' })]
      });
    } catch (err) {
      logger.error(err);
      await utils.sendError(channelOrInteraction, 'Something went wrong while loading this profile.');
    }
  }

  async messageRun(message, args) {
    const member = args.finished ? message.member : await args.rest('member').catch(() => null);
    if (!member) return this.container.utils.sendError(message.channel, 'I couldn\'t find that user in this server.');

    await this.profile(message.channel, member);
  }

  async chatInputRun(interaction) {
    await interaction.deferReply();

    const user = interaction.options.getUser('user') || interaction.user;
    const member = await interaction.guild.members.fetch(user.id).catch(() => null);
    if (!member) return this.container.utils.sendError(interaction, 'I couldn\'t find that user in this server.');

    await this.profile(interaction, member);
  }
}

module.exports = { Profile };
