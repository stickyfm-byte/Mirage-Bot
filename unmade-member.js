const {
  PermissionFlagsBits,
  SlashCommandBuilder,
  MessageFlags,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
} = require('discord.js');

const UNMADE_GUILD_ID = '1527743440878571650';
const CONFIRM_ID = 'unmade_assign_members_confirm';
const CANCEL_ID = 'unmade_assign_members_cancel';

const unmadeMemberCommands = [
  new SlashCommandBuilder()
    .setName('unmade-assign-members')
    .setDescription('Assign the Member role to everyone in Unmade Interactive.')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),
];

async function getSetup(interaction) {
  const guild = interaction.guild;
  if (!guild || guild.id !== UNMADE_GUILD_ID) {
    throw new Error('This command is only available in Unmade Interactive.');
  }
  if (interaction.user.id !== guild.ownerId) {
    throw new Error('Only the Unmade Interactive server owner can use this command.');
  }

  const me = await guild.members.fetchMe();
  if (!me.permissions.has(PermissionFlagsBits.ManageRoles)) {
    throw new Error('Mirage Bot needs the Manage Roles permission.');
  }

  await guild.roles.fetch();
  const role = guild.roles.cache.find(item => item.name.toLowerCase() === 'member');
  if (!role) throw new Error('The **Member** role does not exist. Run `/unmade-create` first.');
  if (!role.editable || role.position >= me.roles.highest.position) {
    throw new Error('The **Member** role must be below Mirage Bot\'s highest role.');
  }

  return { guild, role };
}

// Use Discord's paginated REST member-list endpoint rather than Gateway
// opcode 8 (Request Guild Members), which can be rate-limited on larger servers.
async function fetchAllMembers(guild) {
  const members = new Map();
  let after;

  while (true) {
    const page = await guild.members.list({
      limit: 1000,
      ...(after ? { after } : {}),
    });

    // discord.js returns a Collection here; accept arrays as a fallback.
    const pageMembers = Array.isArray(page)
      ? page
      : page && typeof page.values === 'function'
        ? [...page.values()]
        : [];

    if (pageMembers.length === 0) break;

    for (const member of pageMembers) members.set(member.id, member);

    const lastMember = pageMembers[pageMembers.length - 1];
    if (pageMembers.length < 1000) break;
    if (lastMember.id === after) {
      throw new Error('Discord returned a repeated member page. Please retry later.');
    }
    after = lastMember.id;
  }

  return members;
}

async function showPreview(interaction) {
  try {
    const { guild, role } = await getSetup(interaction);
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const members = await fetchAllMembers(guild);
    const targets = [...members.values()].filter(member => !member.user.bot && !member.roles.cache.has(role.id));
    if (!targets.length) {
      return interaction.editReply('Everyone already has the **Member** role. No changes were needed.');
    }

    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(CONFIRM_ID).setLabel('Assign Member role').setStyle(ButtonStyle.Primary),
      new ButtonBuilder().setCustomId(CANCEL_ID).setLabel('Cancel').setStyle(ButtonStyle.Secondary),
    );

    return interaction.editReply({
      content:
        '**UNMADE INTERACTIVE — MEMBER ROLE ASSIGNMENT**\n\n' +
        'This will assign the **Member** role to **' + targets.length + '** members who do not already have it.\n' +
        'Existing roles and permissions will not be changed. Bot accounts will be skipped.\n\n' +
        'Would you like to continue?',
      components: [row],
    });
  } catch (error) {
    const message = error.message || 'Could not prepare the role assignment.';
    if (interaction.deferred || interaction.replied) return interaction.editReply(message);
    return interaction.reply({ content: message, flags: MessageFlags.Ephemeral });
  }
}

async function assignMembers(interaction) {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  try {
    const { guild, role } = await getSetup(interaction);
    const members = await fetchAllMembers(guild);
    const targets = [...members.values()].filter(member => !member.user.bot && !member.roles.cache.has(role.id));

    let assigned = 0;
    let failed = 0;
    for (const member of targets) {
      try {
        await member.roles.add(role, 'Unmade Interactive initial Member role assignment.');
        assigned++;
      } catch (error) {
        failed++;
        console.warn('[unmade-assign-members] Could not assign Member to ' + member.id + ':', error.message);
      }
    }

    return interaction.editReply(
      '**Member role assignment completed.**\n\n' +
      'Successfully assigned: **' + assigned + '**\n' +
      'Already had the role or skipped: **' + (members.size - targets.length) + '**\n' +
      'Failed: **' + failed + '**\n\n' +
      'No existing roles or server members were removed.'
    );
  } catch (error) {
    console.error('[unmade-assign-members] Assignment failed:', error);
    return interaction.editReply('The assignment could not be completed: ' + (error.message || 'Unknown error'));
  }
}

function registerUnmadeMember(client) {
  client.on('interactionCreate', async interaction => {
    if (interaction.isChatInputCommand() && interaction.commandName === 'unmade-assign-members') {
      return showPreview(interaction);
    }

    if (!interaction.isButton() || ![CONFIRM_ID, CANCEL_ID].includes(interaction.customId)) return;

    if (!interaction.guild || interaction.guild.id !== UNMADE_GUILD_ID ||
        interaction.user.id !== interaction.guild.ownerId) {
      return interaction.reply({ content: 'Only the Unmade Interactive server owner can use this prompt.', flags: MessageFlags.Ephemeral });
    }

    if (interaction.customId === CANCEL_ID) {
      return interaction.update({ content: 'Role assignment cancelled. No changes were made.', components: [] });
    }

    return assignMembers(interaction);
  });
}

module.exports = { unmadeMemberCommands, registerUnmadeMember };
