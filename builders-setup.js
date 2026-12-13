const { ChannelType, PermissionFlagsBits, SlashCommandBuilder, MessageFlags } = require('discord.js');

const builderCommands = [
  new SlashCommandBuilder()
    .setName('builders-setup')
    .setDescription('Create the temporary Mirage Builders department structure.')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),
];

const roleDefinitions = [
  { name: 'Founder', color: 0xD4AF37, hoist: true },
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
  const write = [...read, PermissionFlagsBits.SendMessages, PermissionFlagsBits.AttachFiles, PermissionFlagsBits.EmbedLinks];

  if (access === 'public') {
    overwrites[0] = { id: guild.roles.everyone.id, allow: read, deny: readOnly ? [PermissionFlagsBits.SendMessages] : [] };
    for (const name of ['Founder', 'Build Director', 'Build Manager']) {
      add(name, [...write, PermissionFlagsBits.ManageMessages]);
    }
  } else if (access === 'builders') {
    for (const name of ['Founder', 'Build Director', 'Build Manager', 'Senior Builder', 'Builder', 'Trial Builder', 'Guest Builder']) {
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
        await upsertText(guild, category, name, topic, overwritesFor(guild, roles, access, access === 'public'));
      }
    }

    const voicePermissions = overwritesFor(guild, roles, 'builders');
    const voiceCategory = await upsertCategory(guild, 'VOICE CHANNELS', voicePermissions);
    await upsertVoice(guild, voiceCategory, 'General Building', voicePermissions);
    await upsertVoice(guild, voiceCategory, 'Project Coordination', voicePermissions);
    await upsertVoice(guild, voiceCategory, 'Management Room', overwritesFor(guild, roles, 'management'));

    const guidelines = guild.channels.cache.find(c => c.type === ChannelType.GuildText && c.name === 'builder-guidelines');
    if (guidelines) {
      const recent = await guidelines.messages.fetch({ limit: 5 });
      if (recent.size === 0) {
        await guidelines.send({ embeds: [
          {
            color: 0x8F2638,
            title: 'MIRAGE BUILDERS',
            description: '**OFFICIAL GUIDELINES · PART I**\\n\\n' +
              '**01 — BUILDING STANDARDS**\\n' +
              '• All builds must meet the quality and architectural standards expected of Mirage Productions.\\n' +
              '• Demonstrate attention to detail, creativity, consistency and an understanding of each project’s intended atmosphere.\\n' +
              '• Follow the assigned palette, architectural direction and environmental requirements.\\n' +
              '• Do not make significant design changes without management approval.\\n' +
              '• Rushed, unfinished or deliberately low-quality submissions may be rejected.\\n\\n' +
              '**02 — PROJECT RESPONSIBILITIES**\\n' +
              '• Only work on projects assigned or explicitly approved by management.\\n' +
              '• Follow the requirements, deadlines and instructions provided with each assignment.\\n' +
              '• Keep management informed of progress, delays and technical difficulties.\\n' +
              '• Do not abandon an assignment without informing management.\\n' +
              '• Never interfere with another builder’s work without permission.\\n\\n' +
              '**03 — COMMUNICATION**\\n' +
              '• Remain respectful and professional with all department members.\\n' +
              '• Use designated channels for discussions, submissions and coordination.\\n' +
              '• Follow instructions from authorised department management.\\n' +
              '• Constructive criticism is encouraged; personal attacks and hostility are not.',
            footer: { text: 'MIRAGE PRODUCTIONS · BUILDING DEPARTMENT' },
          },
          {
            color: 0x8F2638,
            title: 'MIRAGE BUILDERS',
            description: '**OFFICIAL GUIDELINES · PART II**\\n\\n' +
              '**04 — CONFIDENTIALITY**\\n' +
              '• Unreleased builds, screenshots, recordings and production information must remain confidential.\\n' +
              '• Do not share schematics, world files or internal documents outside the department without approval.\\n' +
              '• Do not leak upcoming episodes, locations, events or production details.\\n' +
              '• Report accidental disclosures or unauthorised access to management.\\n\\n' +
              '**05 — SERVER AND WORLD INTEGRITY**\\n' +
              '• Do not damage, modify or interfere with existing builds.\\n' +
              '• Do not use exploits, glitches or unauthorised tools.\\n' +
              '• Do not take, duplicate or redistribute Mirage resources without permission.\\n' +
              '• Respect permissions and the boundaries of your assigned work.\\n\\n' +
              '**06 — SUBMISSIONS AND REVIEWS**\\n' +
              '• Submit completed work in the designated channel with requested screenshots and details.\\n' +
              '• Be prepared to make reasonable revisions when requested.\\n' +
              '• Management may reject work that does not meet project requirements.\\n' +
              '• A build is not final until it has been approved.\\n\\n' +
              '**07 — RANKS AND AUTHORITY**\\n' +
              '• Department ranks represent responsibility and trust, not immunity from regulations.\\n' +
              '• Senior builders are expected to set an example.\\n' +
              '• Promotions depend on ability, reliability, consistency and conduct.\\n' +
              '• No rank exempts anyone from these guidelines.',
            footer: { text: 'MIRAGE PRODUCTIONS · BUILDING DEPARTMENT' },
          },
          {
            color: 0x8F2638,
            title: 'MIRAGE BUILDERS',
            description: '**OFFICIAL GUIDELINES · PART III**\\n\\n' +
              '**08 — PROFESSIONAL CONDUCT**\\n' +
              'The following are unacceptable:\\n' +
              '• Deliberate disruption of department operations.\\n' +
              '• Harassment, discrimination or targeted hostility.\\n' +
              '• Leaking confidential information.\\n' +
              '• Misuse of permissions or department resources.\\n' +
              '• Sabotaging another member’s work.\\n' +
              '• Repeatedly ignoring reasonable management instructions.\\n' +
              '• Claiming another person’s work as your own.\\n\\n' +
              '**09 — ACCOUNTABILITY**\\n' +
              'Violations may result in a formal warning, removal from an assignment, suspension of building permissions, demotion or removal from the department. Serious incidents may be documented in internal department records. Disciplinary decisions take the severity and circumstances into account.\\n\\n' +
              '**FINAL STATEMENT**\\n' +
              'Membership in Mirage Builders is a responsibility. We expect reliability, discipline, creativity and respect for the work of others. The standard of Mirage Productions is reflected in everything we create. Every member is expected to uphold it.',
            footer: { text: 'MIRAGE PRODUCTIONS · BUILDING DEPARTMENT' },
          },
        ] });
      }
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
      'Created or updated 7 roles, 6 categories, 21 text channels and 3 voice channels. ' +
      'No members were assigned roles and no existing channels or roles were deleted.\n\n' +
      'Assign roles manually, test permissions, then remove Mirage Bot from this server.'
    );
  } catch (error) {
    console.error('[builders-setup] Setup failed:', error);
    return interaction.editReply('Setup stopped: ' + error.message + '\n\nFix the issue and run /builders-setup again.');
  }
}

function registerBuildersSetup(client) {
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
