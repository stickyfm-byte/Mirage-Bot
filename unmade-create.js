const {
  ChannelType,
  PermissionFlagsBits,
  SlashCommandBuilder,
  MessageFlags,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
} = require('discord.js');

const unmadeCommands = [
  new SlashCommandBuilder()
    .setName('unmade-create')
    .setDescription('Create the official Unmade Interactive Discord structure.')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),
];

const ROLE_DEFINITIONS = [
  { name: 'Owner', color: 0xFFFFFF, hoist: true, permissions: [PermissionFlagsBits.Administrator] },
  { name: 'Management', color: 0x8FBFE8, hoist: true, permissions: [] },
  { name: 'Administrator', color: 0x6EA8D8, hoist: true, permissions: [PermissionFlagsBits.Administrator] },
  { name: 'Developer', color: 0x557FA8, hoist: true, permissions: [] },
  { name: 'Staff', color: 0x7893AA, hoist: true, permissions: [] },
  { name: 'Member', color: 0xAAB6C2, hoist: false, permissions: [] },
];

const CHANNELS = [
  { name: '【📢】- announcements', topic: 'Official announcements from Unmade Interactive.' },
  { name: '【📰】- updates', topic: 'Development updates, releases and project news.' },
  { name: '【🛠️】- bug-fixes', topic: 'Confirmed bug fixes and maintenance notices.' },
  { name: '【📋】- about-us', topic: 'Information about Unmade Interactive and its work.' },
  { name: '【📜】- rules', topic: 'Official community and server rules.' },
];

const CONFIRM_ID = 'unmade_create_confirm';
const CANCEL_ID = 'unmade_create_cancel';

async function preview(interaction) {
  if (!interaction.guild) {
    return interaction.reply({ content: 'Use this command inside the Unmade Interactive Discord server.', flags: MessageFlags.Ephemeral });
  }
  if (interaction.user.id !== interaction.guild.ownerId) {
    return interaction.reply({ content: 'Only the server owner can run this rebuild.', flags: MessageFlags.Ephemeral });
  }

  const guild = interaction.guild;
  await guild.channels.fetch();
  await guild.roles.fetch();
  const me = await guild.members.fetchMe();

  if (!me.permissions.has(PermissionFlagsBits.ManageChannels) ||
      !me.permissions.has(PermissionFlagsBits.ManageRoles)) {
    return interaction.reply({
      content: 'Mirage Bot needs Manage Channels and Manage Roles permissions. No changes have been made.',
      flags: MessageFlags.Ephemeral,
    });
  }

  const deletableChannels = guild.channels.cache.filter(channel => channel.deletable);
  const deletableRoles = guild.roles.cache.filter(role =>
    role.id !== guild.id && !role.managed && role.editable && role.position < me.roles.highest.position
  );

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(CONFIRM_ID).setLabel('Confirm rebuild').setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId(CANCEL_ID).setLabel('Cancel').setStyle(ButtonStyle.Secondary),
  );

  return interaction.reply({
    content:
      '**UNMADE INTERACTIVE — SERVER REBUILD**\n\n' +
      'This will:\n' +
      '• Delete up to **' + deletableChannels.size + '** removable channels and categories.\n' +
      '• Delete up to **' + deletableRoles.size + '** removable, non-managed roles.\n' +
      '• Create the six Unmade Interactive roles and five information channels.\n' +
      '• Make all five channels readable by everyone, with posting restricted to Owner and Administrator roles.\n\n' +
      '**Existing members will not be kicked, banned, or removed.** Managed integration roles, @everyone, and the bot\'s own highest role are protected.\n\n' +
      'Deleted channels, messages and role assignments cannot be automatically restored. Confirm only if you are certain.',
    components: [row],
    flags: MessageFlags.Ephemeral,
  });
}

async function rebuild(interaction) {
  const guild = interaction.guild;
  if (!guild || interaction.user.id !== guild.ownerId) {
    return interaction.reply({ content: 'Only the server owner can confirm this rebuild.', flags: MessageFlags.Ephemeral });
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  try {
    const me = await guild.members.fetchMe();
    if (!me.permissions.has(PermissionFlagsBits.ManageChannels) ||
        !me.permissions.has(PermissionFlagsBits.ManageRoles)) {
      throw new Error('Mirage Bot needs Manage Channels and Manage Roles permissions.');
    }

    await guild.channels.fetch();
    await guild.roles.fetch();

    const channelsToDelete = [...guild.channels.cache.values()].filter(channel => channel.deletable);
    let deletedChannels = 0;
    for (const channel of channelsToDelete) {
      await channel.delete('Unmade Interactive rebuild confirmed by server owner.');
      deletedChannels++;
    }

    await guild.roles.fetch();
    const rolesToDelete = [...guild.roles.cache.values()].filter(role =>
      role.id !== guild.id &&
      !role.managed &&
      role.editable &&
      role.position < me.roles.highest.position
    );
    let deletedRoles = 0;
    for (const role of rolesToDelete) {
      try {
        // A role may disappear after the cache snapshot or during a retry.
        // Discord's Unknown Role response means there is nothing left to delete.
        await role.delete('Unmade Interactive rebuild confirmed by server owner.');
        deletedRoles++;
      } catch (error) {
        if (error.code === 10011 || error.status === 404) {
          console.warn(`[unmade-create] Role ${role.id} was already missing; continuing.`);
          continue;
        }
        throw error;
      }
    }

    const roles = new Map();
    for (const definition of ROLE_DEFINITIONS) {
      const role = await guild.roles.create({
        name: definition.name,
        color: definition.color,
        hoist: definition.hoist,
        permissions: definition.permissions,
        mentionable: false,
        reason: 'Create official Unmade Interactive role structure.',
      });
      roles.set(definition.name, role);
    }

    const ownerMember = await guild.members.fetch(guild.ownerId);
    await ownerMember.roles.add(roles.get('Owner'), 'Assign Unmade Interactive Owner role.');

    const writePermissions = [
      PermissionFlagsBits.ViewChannel,
      PermissionFlagsBits.ReadMessageHistory,
      PermissionFlagsBits.SendMessages,
      PermissionFlagsBits.SendMessagesInThreads,
      PermissionFlagsBits.CreatePublicThreads,
      PermissionFlagsBits.CreatePrivateThreads,
      PermissionFlagsBits.AddReactions,
      PermissionFlagsBits.ManageMessages,
    ];

    for (const definition of CHANNELS) {
      const overwrites = [
        {
          id: guild.roles.everyone.id,
          allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ReadMessageHistory],
          deny: [
            PermissionFlagsBits.SendMessages,
            PermissionFlagsBits.SendMessagesInThreads,
            PermissionFlagsBits.CreatePublicThreads,
            PermissionFlagsBits.CreatePrivateThreads,
            PermissionFlagsBits.AddReactions,
          ],
        },
        { id: roles.get('Owner').id, allow: writePermissions },
        { id: roles.get('Administrator').id, allow: writePermissions },
        { id: me.id, allow: writePermissions },
      ];

      await guild.channels.create({
        name: definition.name,
        type: ChannelType.GuildText,
        topic: definition.topic,
        permissionOverwrites: overwrites,
        reason: 'Create official Unmade Interactive information channel.',
      });
    }

    return interaction.editReply(
      '**Unmade Interactive server structure created successfully.**\n\n' +
      'Deleted ' + deletedChannels + ' channels/categories and ' + deletedRoles + ' removable roles.\n' +
      'Created 6 roles and 5 information channels. Existing members were preserved.'
    );
  } catch (error) {
    console.error('[unmade-create] Rebuild failed:', error);
    return interaction.editReply(
      'The rebuild stopped because of an error: ' + error.message + '\n\n' +
      'Some changes may already have been applied. Check the server before running the command again.'
    );
  }
}

function registerUnmadeCreate(client) {
  client.on('interactionCreate', async interaction => {
    if (interaction.isChatInputCommand() && interaction.commandName === 'unmade-create') {
      try {
        await preview(interaction);
      } catch (error) {
        console.error('[unmade-create] Preview failed:', error);
        if (interaction.isRepliable() && !interaction.replied && !interaction.deferred) {
          await interaction.reply({ content: 'Could not prepare the rebuild preview. Check the bot console.', flags: MessageFlags.Ephemeral }).catch(() => {});
        }
      }
      return;
    }

    if (!interaction.isButton() || ![CONFIRM_ID, CANCEL_ID].includes(interaction.customId)) return;

    if (interaction.customId === CANCEL_ID) {
      if (interaction.user.id !== interaction.guild?.ownerId) {
        return interaction.reply({ content: 'Only the server owner can cancel this setup prompt.', flags: MessageFlags.Ephemeral });
      }
      return interaction.update({ content: 'Unmade Interactive setup cancelled. No changes were made.', components: [] });
    }

    if (!interaction.guild || interaction.user.id !== interaction.guild.ownerId) {
      return interaction.reply({ content: 'Only the server owner can confirm this rebuild.', flags: MessageFlags.Ephemeral });
    }

    try {
      await rebuild(interaction);
    } catch (error) {
      console.error('[unmade-create] Confirmation failed:', error);
      if (interaction.isRepliable() && !interaction.replied && !interaction.deferred) {
        await interaction.reply({ content: 'The rebuild could not be completed. Check the bot console.', flags: MessageFlags.Ephemeral }).catch(() => {});
      }
    }
  });
}

module.exports = { unmadeCommands, registerUnmadeCreate };
