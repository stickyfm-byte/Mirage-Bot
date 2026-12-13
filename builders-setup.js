const { ChannelType, PermissionFlagsBits, SlashCommandBuilder, MessageFlags, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');

const builderCommands = [
  new SlashCommandBuilder()
    .setName('builders-setup')
    .setDescription('Create the temporary Mirage Builders department structure.')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),
];

const roleDefinitions = [
  { name: 'Founder', color: 0xD4AF37, hoist: true },
  { name: 'Admin', color: 0x7B2CBF, hoist: true },
  { name: 'Build Director', color: 0x9B1C31, hoist: true },
  { name: 'Build Manager', color: 0xB56B36, hoist: true },
  { name: 'Senior Builder', color: 0x526A91, hoist: true },
  { name: 'Builder', color: 0x718096, hoist: true },
  { name: 'Trial Builder', color: 0x8A8F98, hoist: true },
  { name: 'Guest Builder', color: 0xA5A5A5, hoist: false },
];

const plans = [
  ['INFORMATION', 'public', [
    ['welcome', 'Welcome and start here for Mirage Builders.'],
    ['announcements', 'Official department announcements.'],
    ['builder-guidelines', 'Standards and expectations for all builders.'],
    ['department-information', 'Department structure and procedures.'],
  ]],
  ['GENERAL', 'builders', [
    ['general', 'General discussion for department members.'],
    ['introductions', 'Introduce yourself and your building experience.'],
    ['builder-showcase', 'Share portfolio pieces and completed builds.'],
    ['inspiration', 'References, concepts, palettes and architectural inspiration.'],
  ]],
  ['CONSTRUCTION', 'builders', [
    ['build-discussion', 'Discuss techniques, palettes, scale and design.'],
    ['project-assignments', 'Management posts approved assignments and requirements.'],
    ['work-in-progress', 'Share screenshots and progress updates.'],
    ['build-submissions', 'Submit completed work for management review.'],
    ['feedback', 'Constructive feedback and requested revisions.'],
    ['schematics-and-resources', 'Approved schematics, references and resources.'],
  ]],
  ['PROJECT MANAGEMENT', 'builders', [
    ['active-projects', 'Current approved projects and their status.'],
    ['project-updates', 'Progress reports, blockers and scope changes.'],
    ['completed-projects', 'Archive of approved completed construction projects.'],
    ['build-coordination', 'Coordinate builders, responsibilities and production needs.'],
  ]],
  ['STAFF ONLY', 'management', [
    ['staff-chat', 'Private discussion for department management.'],
    ['builder-evaluations', 'Private trial reviews and promotion recommendations.'],
    ['internal-reports', 'Confidential operational and conduct reports.'],
    ['department-logs', 'Internal record of assignments and department decisions.'],
  ]],
];

function overwritesFor(guild, roles, access, readOnly = false) {
  const overwrites = [{ id: guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] }];
  const add = (name, allow, deny = []) => {
    const role = roles.get(name);
    if (role) overwrites.push({ id: role.id, allow, deny });
  };
  const read = [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ReadMessageHistory];
  const write = [...read, PermissionFlagsBits.SendMessages, PermissionFlagsBits.AttachFiles, PermissionFlagsBits.EmbedLinks, PermissionFlagsBits.AddReactions];

  if (access === 'public') {
    overwrites[0] = { id: guild.roles.everyone.id, allow: read, deny: readOnly ? [PermissionFlagsBits.SendMessages] : [] };
    for (const name of ['Founder', 'Admin', 'Build Director', 'Build Manager']) {
      add(name, [...write, PermissionFlagsBits.ManageMessages]);
    }
    if (guild.members.me) {
      overwrites.push({ id: guild.members.me.id, allow: [...write, PermissionFlagsBits.ManageMessages] });
    }
  } else if (access === 'builders') {
    for (const name of ['Founder', 'Admin', 'Build Director', 'Build Manager', 'Senior Builder', 'Builder', 'Trial Builder', 'Guest Builder']) {
      add(name, write);
    }
  } else {
    for (const name of ['Founder', 'Build Director', 'Build Manager']) {
      add(name, [...write, PermissionFlagsBits.ManageMessages]);
    }
  }
  return overwrites;
}

async function upsertRole(guild, def) {
  let role = guild.roles.cache.find(r => r.name === def.name);
  if (!role) role = await guild.roles.create({
    name: def.name, color: def.color, hoist: def.hoist,
    reason: 'Temporary Mirage Builders server setup',
  });
  return role;
}

async function upsertCategory(guild, name, permissions) {
  let category = guild.channels.cache.find(c => c.type === ChannelType.GuildCategory && c.name === name);
  if (!category) category = await guild.channels.create({
    name, type: ChannelType.GuildCategory, permissionOverwrites: permissions,
    reason: 'Temporary Mirage Builders server setup',
  });
  else await category.permissionOverwrites.set(permissions);
  return category;
}

async function upsertText(guild, category, name, topic, permissions) {
  let channel = guild.channels.cache.find(c => c.type === ChannelType.GuildText && c.name === name);
  if (!channel) {
    await guild.channels.create({
      name, type: ChannelType.GuildText, parent: category.id, topic,
      permissionOverwrites: permissions, reason: 'Temporary Mirage Builders server setup',
    });
    return;
  }
  if (channel.parentId !== category.id) await channel.setParent(category.id, { lockPermissions: false });
  await channel.setTopic(topic);
  await channel.permissionOverwrites.set(permissions);
}

async function upsertVoice(guild, category, name, permissions) {
  let channel = guild.channels.cache.find(c => c.type === ChannelType.GuildVoice && c.name === name);
  if (!channel) {
    await guild.channels.create({
      name, type: ChannelType.GuildVoice, parent: category.id,
      permissionOverwrites: permissions, reason: 'Temporary Mirage Builders server setup',
    });
    return;
  }
  if (channel.parentId !== category.id) await channel.setParent(category.id, { lockPermissions: false });
  await channel.permissionOverwrites.set(permissions);
}


async function unlockBuilderChannels(guild, role) {
  const allowedParents = new Set(['GENERAL', 'CONSTRUCTION', 'PROJECT MANAGEMENT', 'VOICE CHANNELS']);
  const permissions = {
    ViewChannel: true, ReadMessageHistory: true, SendMessages: true,
    AttachFiles: true, EmbedLinks: true, AddReactions: true,
    Connect: true, Speak: true,
  };
  await guild.channels.fetch();
  for (const channel of guild.channels.cache.values()) {
    const categoryMatch = channel.type === ChannelType.GuildCategory && allowedParents.has(channel.name);
    const childMatch = channel.parent && allowedParents.has(channel.parent.name) && channel.name !== 'Management Room';
    if (categoryMatch || childMatch) {
      await channel.permissionOverwrites.edit(role.id, permissions, {
        reason: 'Unlock Builders channels after verification',
      });
    }
  }
}

async function grantBuilderAccess(guild, userId) {
  const role = guild.roles.cache.find(item => item.name === 'Guest Builder');
  if (!role) throw new Error('Guest Builder role is missing.');
  const member = await guild.members.fetch(userId);
  if (!member.roles.cache.has(role.id)) {
    await member.roles.add(role, 'Confirmed they have read the Builders guidelines.');
  }
  await unlockBuilderChannels(guild, role);
  console.log('[builders-setup] Verified builder ' + userId + ' in guild ' + guild.id + '.');
}

async function setup(interaction) {
  const guild = interaction.guild;
  if (!guild) return interaction.reply({ content: 'Run this command inside the dedicated Mirage Builders server.', flags: MessageFlags.Ephemeral });
  if (interaction.user.id !== guild.ownerId) {
    return interaction.reply({ content: 'Only the server owner can run the initial setup.', flags: MessageFlags.Ephemeral });
  }
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  try {
    const me = await guild.members.fetchMe();
    if (!me.permissions.has(PermissionFlagsBits.ManageRoles) || !me.permissions.has(PermissionFlagsBits.ManageChannels)) {
      throw new Error('Mirage Bot needs Manage Roles and Manage Channels permissions.');
    }
    await guild.roles.fetch();
    await guild.channels.fetch();

    const roles = new Map();
    for (const def of roleDefinitions) roles.set(def.name, await upsertRole(guild, def));

    const topCreatedRole = Math.max(...[...roles.values()].map(r => r.position));
    if (me.roles.highest.position <= topCreatedRole) {
      throw new Error('Move the Mirage Bot role above the Mirage department roles, then run /builders-setup again.');
    }

    for (const [categoryName, access, channels] of plans) {
      const category = await upsertCategory(guild, categoryName, overwritesFor(guild, roles, access));
      for (const [name, topic] of channels) {
        const preVerification = name === 'welcome' || name === 'builder-guidelines';
        const channelAccess = preVerification ? 'public' : (access === 'public' ? 'builders' : access);
        await upsertText(
          guild, category, name, topic,
          overwritesFor(guild, roles, channelAccess, preVerification)
        );
      }
    }

    const voicePermissions = overwritesFor(guild, roles, 'builders');
    const voiceCategory = await upsertCategory(guild, 'VOICE CHANNELS', voicePermissions);
    await upsertVoice(guild, voiceCategory, 'General Building', voicePermissions);
    await upsertVoice(guild, voiceCategory, 'Project Coordination', voicePermissions);
    await upsertVoice(guild, voiceCategory, 'Management Room', overwritesFor(guild, roles, 'management'));

    const guidelines = guild.channels.cache.find(c => c.type === ChannelType.GuildText && c.name === 'builder-guidelines');
    if (guidelines) {
      const handbook = {
        color: 0x8F2638,
        title: 'MIRAGE PRODUCTIONS | BUILDERS DEPARTMENT',
        description:
          '**DEPARTMENT HANDBOOK**\n' +
          'These standards apply to every member of Mirage Builders, regardless of rank or experience.\n\n' +
          '**01  BUILDING STANDARDS**\n' +
          '• Deliver work that meets the quality, detail and atmosphere required by the project.\n' +
          '• Follow the approved palette, scale, references and architectural direction.\n' +
          '• Do not make major design changes without management approval.\n' +
          '• Incomplete or below-standard work may be returned for revision.\n\n' +
          '**02  PROJECT RESPONSIBILITIES**\n' +
          '• Work only on projects assigned or approved by management.\n' +
          '• Follow the agreed requirements, deadlines and instructions.\n' +
          '• Keep the responsible manager informed about progress, delays or blockers.\n' +
          '• Do not abandon an assignment or alter another builder’s work without notice and approval.\n\n' +
          '**03  COMMUNICATION**\n' +
          '• Be respectful, clear and professional in all department channels.\n' +
          '• Keep discussions, progress reports and submissions in their designated channels.\n' +
          '• Accept constructive feedback and follow reasonable instructions from authorised management.\n\n' +
          '**04  CONFIDENTIALITY**\n' +
          '• Unreleased builds, screenshots, recordings, schematics and production details are confidential.\n' +
          '• Do not distribute internal files or disclose upcoming episodes, locations or events without approval.\n' +
          '• Report accidental disclosures or unauthorised access to management.\n\n' +
          '**05  WORLD AND RESOURCE INTEGRITY**\n' +
          '• Never damage, modify or interfere with builds outside your assignment.\n' +
          '• Exploits, glitches, unauthorised tools and misuse of permissions are prohibited.\n' +
          '• Do not take, duplicate or redistribute Mirage resources without permission.\n\n' +
          '**06  SUBMISSIONS AND REVIEW**\n' +
          '• Submit completed work in #build-submissions with the requested screenshots and details.\n' +
          '• Make reasonable revisions when requested by management.\n' +
          '• Work is not considered complete until it has been reviewed and approved.\n\n' +
          '**07  RANKS AND RESPONSIBILITY**\n' +
          '• Rank reflects responsibility and trust; it does not grant exemption from these standards.\n' +
          '• Senior members are expected to lead by example. Promotions are based on skill, reliability, consistency and conduct.\n\n' +
          '**08  PROFESSIONAL CONDUCT**\n' +
          'Harassment, discrimination, sabotage, leaking information, claiming another person’s work, disrupting operations or repeatedly disregarding management instructions are unacceptable.\n\n' +
          '**09  ACCOUNTABILITY**\n' +
          'Violations may result in a warning, reassignment, suspension of permissions, demotion or removal from the department. Serious incidents may be recorded in internal department logs. Decisions will reflect the severity and circumstances of the incident.\n\n' +
          '**FINAL EXPECTATION**\n' +
          'Membership in Mirage Builders is a responsibility. Every member is expected to demonstrate discipline, reliability, creativity and respect for the work of others. The standard of Mirage Productions must be upheld in every project.',
        footer: { text: 'MIRAGE PRODUCTIONS  •  BUILDING DEPARTMENT' },
      };

      const emojis = await guild.emojis.fetch();
      const verifyEmoji = emojis.find(emoji => emoji.name === 'verify');
      if (!verifyEmoji) {
        throw new Error('The custom emoji named :verify: was not found in this server. Add the verify emoji to Mirage Builders, then run /builders-setup again.');
      }

      const recent = await guidelines.messages.fetch({ limit: 50 });
      const previousGuidelines = recent.filter(message =>
        message.author.id === interaction.client.user.id &&
        message.embeds.some(embed =>
          (embed.title === 'MIRAGE BUILDERS' || embed.title === 'MIRAGE PRODUCTIONS | BUILDERS DEPARTMENT') &&
          (embed.footer?.text === 'MIRAGE PRODUCTIONS · BUILDING DEPARTMENT' ||
           embed.footer?.text === 'MIRAGE PRODUCTIONS  •  BUILDING DEPARTMENT')
        )
      );

      const verificationPrompt =
        'Read the entire handbook above. When you have finished, react with ' +
        verifyEmoji.toString() +
        ' to confirm that you have read and understood the Builders guidelines. This grants the **Guest Builder** role and unlocks the rest of the server.';

      const verificationButton = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId('mirage_builders_verify')
          .setLabel('I have read the guidelines')
          .setStyle(ButtonStyle.Success)
          .setEmoji({ id: verifyEmoji.id, name: verifyEmoji.name })
      );

      let handbookMessage;
      if (previousGuidelines.size > 0) {
        const [primary, ...duplicates] = [...previousGuidelines.values()];
        handbookMessage = await primary.edit({
          content: verificationPrompt,
          embeds: [handbook],
          components: [verificationButton],
        });
        for (const duplicate of duplicates) await duplicate.delete().catch(() => {});
      } else {
        handbookMessage = await guidelines.send({
          content: verificationPrompt,
          embeds: [handbook],
          components: [verificationButton],
        });
      }

      const alreadyReacted = handbookMessage.reactions.cache.some(
        reaction => reaction.emoji.name === 'verify'
      );
      if (!alreadyReacted) await handbookMessage.react(`${verifyEmoji.name}:${verifyEmoji.id}`);
    }

    const welcome = guild.channels.cache.find(c => c.type === ChannelType.GuildText && c.name === 'welcome');
    if (welcome) {
      const recent = await welcome.messages.fetch({ limit: 5 });
      if (recent.size === 0) {
        await welcome.send({ embeds: [{
          color: 0x8F2638,
          title: 'MIRAGE BUILDERS',
          description: 'Welcome to the official construction department of Mirage Productions.\n\n' +
            'This server is the central workspace for builders, project assignments and construction reviews.\n\n' +
            '**Start here:**\n1. Read #builder-guidelines.\n2. Review #department-information.\n' +
            '3. Introduce yourself in #introductions.\n4. Wait for an approved assignment before modifying official production builds.',
          footer: { text: 'MIRAGE PRODUCTIONS · BUILDING DEPARTMENT' },
        }] });
      }
    }

    console.log('[builders-setup] Completed in guild ' + guild.id + ' (' + guild.name + ').');
    return interaction.editReply(
      '**Mirage Builders has been configured.**\n\n' +
      'Created or updated 8 roles, 6 categories, 21 text channels and 3 voice channels. ' +
      'New members can only see #welcome and #builder-guidelines until they react with :verify:. ' +
      'The reaction grants Guest Builder access. No existing channels or roles were deleted.\n\n' +
      'Test the verification flow and permissions before removing Mirage Bot from this server.'
    );
  } catch (error) {
    console.error('[builders-setup] Setup failed:', error);
    return interaction.editReply('Setup stopped: ' + error.message + '\n\nFix the issue and run /builders-setup again.');
  }
}

function registerBuildersSetup(client) {
  client.on('messageReactionAdd', async (reaction, user) => {
    try {
      if (user.bot) return;
      if (reaction.partial) await reaction.fetch();
      if (reaction.message.partial) await reaction.message.fetch();

      const message = reaction.message;
      if (!message.guild || message.channel.name !== 'builder-guidelines') return;
      if (reaction.emoji.name !== 'verify') return;
      if (!message.embeds.some(embed =>
        embed.title === 'MIRAGE PRODUCTIONS | BUILDERS DEPARTMENT' &&
        embed.footer?.text === 'MIRAGE PRODUCTIONS  •  BUILDING DEPARTMENT'
      )) return;

      await grantBuilderAccess(message.guild, user.id);
    } catch (error) {
      console.error('[builders-setup] Verification reaction failed:', error);
    }
  });

  client.on('interactionCreate', async interaction => {
    if (!interaction.isButton() || interaction.customId !== 'mirage_builders_verify') return;
    try {
      if (!interaction.inGuild() || interaction.channel?.name !== 'builder-guidelines') {
        return interaction.reply({ content: 'Use the verification button in #builder-guidelines.', flags: MessageFlags.Ephemeral });
      }
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      await grantBuilderAccess(interaction.guild, interaction.user.id);
      return interaction.editReply('Verification complete. **Guest Builder** has been assigned and channel permissions have been synchronised. Refresh Discord if channels do not appear immediately.');
    } catch (error) {
      console.error('[builders-setup] Verification button failed:', error);
      const message = 'Verification could not be completed: ' + error.message;
      if (interaction.deferred || interaction.replied) return interaction.editReply(message);
      return interaction.reply({ content: message, flags: MessageFlags.Ephemeral });
    }
  });

  client.on('interactionCreate', async interaction => {
    if (!interaction.isChatInputCommand() || interaction.commandName !== 'builders-setup') return;
    try {
      await setup(interaction);
    } catch (error) {
      console.error('[builders-setup] Interaction failed:', error);
      if (interaction.isRepliable() && !interaction.replied && !interaction.deferred) {
        await interaction.reply({ content: 'Setup failed. Check the Mirage Bot console.', flags: MessageFlags.Ephemeral }).catch(() => {});
      }
    }
  });
}

module.exports = { builderCommands, registerBuildersSetup };
