const { Events, SlashCommandBuilder, PermissionFlagsBits, MessageFlags, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelType, ModalBuilder, TextInputBuilder, TextInputStyle } = require("discord.js");
const fs = require("node:fs/promises");
const path = require("node:path");

const CFG = {
  guild: process.env.GUILD_ID || "",
  appChannel: process.env.APPLICATION_REVIEW_CHANNEL_ID || "",
  appLog: process.env.APPLICATION_LOG_CHANNEL_ID || "",
  appStaff: process.env.APPLICATION_STAFF_ROLE_ID || process.env.MODERATOR_ROLE_ID || "",
  ticketCategory: process.env.TICKET_CATEGORY_ID || "",
  ticketStaff: process.env.TICKET_STAFF_ROLE_ID || process.env.MODERATOR_ROLE_ID || "",
  ticketLog: process.env.TICKET_LOG_CHANNEL_ID || "",
  roles: {},
};
try { CFG.roles = JSON.parse(process.env.APPLICATION_ROLE_MAP || "{}"); }
catch { console.error("[workflow] APPLICATION_ROLE_MAP must be valid JSON."); }

const dir = path.join(__dirname, "data");
const appFile = path.join(dir, "applications.json");
const ticketFile = path.join(dir, "tickets.json");
let apps = {};
let tickets = {};
let appQueue = Promise.resolve();
let ticketQueue = Promise.resolve();

async function load(file) {
  await fs.mkdir(dir, { recursive: true });
  try { return JSON.parse(await fs.readFile(file, "utf8")); }
  catch (e) {
    if (e.code !== "ENOENT") throw e;
    await fs.writeFile(file, "{}", { mode: 0o600 });
    return {};
  }
}
function save(file, data, kind) {
  const run = async () => {
    await fs.mkdir(dir, { recursive: true });
    const tmp = file + ".tmp";
    await fs.writeFile(tmp, JSON.stringify(data, null, 2), { mode: 0o600 });
    await fs.rename(tmp, file);
  };
  if (kind === "app") { appQueue = appQueue.catch(() => {}).then(run); return appQueue; }
  ticketQueue = ticketQueue.catch(() => {}).then(run);
  return ticketQueue;
}
function staff(member, role, interaction) {
  const roleMatch = role && (member?.roles?.cache?.has(role) ||
    (Array.isArray(member?.roles) && member.roles.includes(role)));
  return Boolean(interaction?.memberPermissions?.has(PermissionFlagsBits.ManageGuild) ||
    member?.permissions?.has(PermissionFlagsBits.ManageGuild) || roleMatch);
}
function appButtons(id) {
  return [new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId("mirage_app:accept:" + id).setLabel("Accept").setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId("mirage_app:decline:" + id).setLabel("Decline").setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId("mirage_app:ticket:" + id).setLabel("Open Ticket").setStyle(ButtonStyle.Primary)
  )];
}
function ticketButtons() {
  return [new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId("mirage_ticket:claim").setLabel("Claim").setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId("mirage_ticket:close").setLabel("Close ticket").setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId("mirage_ticket:delete").setLabel("Delete ticket").setStyle(ButtonStyle.Danger)
  )];
}
function log(guild, id, payload) {
  if (!id) return Promise.resolve();
  return guild.channels.fetch(id).then(ch => ch?.send(payload)).catch(e => console.error("[workflow] Log delivery failed:", e));
}
async function decide(interaction, action, id) {
  if (!interaction.inGuild() || interaction.guildId !== CFG.guild || !staff(interaction.member, CFG.appStaff, interaction))
    return interaction.reply({ content: "You are not authorised to review applications.", flags: MessageFlags.Ephemeral });
  const app = apps[id];
  if (!app) return interaction.reply({ content: "Application record not found. This may be an older submission.", flags: MessageFlags.Ephemeral });
  if (app.channelId !== interaction.channelId)
    return interaction.reply({ content: "This is not the registered review channel for that application.", flags: MessageFlags.Ephemeral });
  if (app.status !== "pending") return interaction.reply({ content: "This application has already been decided.", flags: MessageFlags.Ephemeral });
  // Acknowledge before member/role fetches and file I/O.
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  let role = null;
  let member = app.discordId ? await interaction.guild.members.fetch(app.discordId).catch(() => null) : null;
  if (action === "accept") {
    const roleId = CFG.roles[app.role];
    if (!roleId) return interaction.editReply("No Discord role is configured for application type **" + app.role + "**. Set APPLICATION_ROLE_MAP first.");
    if (!member) return interaction.editReply("The applicant is not in the Mirage server. The application remains pending.");
    role = await interaction.guild.roles.fetch(roleId).catch(() => null);
    const me = await interaction.guild.members.fetchMe();
    if (!role || !me.permissions.has(PermissionFlagsBits.ManageRoles) || me.roles.highest.comparePositionTo(role) <= 0)
      return interaction.editReply("The configured role is unavailable or above the bot's highest role. No changes were made.");
    try { await member.roles.add(role, "Mirage application accepted by " + interaction.user.tag); }
    catch (e) { console.error("[workflow] Role grant failed:", e); return interaction.editReply("Role assignment failed. The application remains pending."); }
  }
  app.status = action === "accept" ? "accepted" : "declined";
  app.decidedBy = interaction.user.id;
  app.decidedAt = new Date().toISOString();
  app.grantedRoleId = role?.id || null;
  await save(appFile, apps, "app");
  if (member) {
    const description = action === "accept"
      ? "Your **" + app.role + "** application has been accepted. The **" + role.name + "** role has been assigned."
      : "Thank you for applying to Mirage. After reviewing your submission, we will not be proceeding with your application at this time.";
    const dm = new EmbedBuilder().setColor(action === "accept" ? 0x2ecc71 : 0xe74c3c)
      .setTitle("MIRAGE | APPLICATION UPDATE").setDescription("Hello **" + (app.applicantName || "Applicant") + "**,\n\n" + description)
      .setFooter({ text: "Mirage Productions • Applications" }).setTimestamp();
    await member.send({ embeds: [dm] }).catch(e => console.warn("[workflow] Applicant DM failed:", e.message));
  }
  const reviewMessage = interaction.message ||
    (app.reviewMessageId ? await interaction.channel.messages.fetch(app.reviewMessageId).catch(() => null) : null);
  if (reviewMessage) await reviewMessage.edit({
    components: [],
    embeds: reviewMessage.embeds.map(e => EmbedBuilder.from(e)
      .setFooter({ text: "Mirage Productions • " + app.status.toUpperCase() + " by " + interaction.user.tag }))
  }).catch(() => {});
  const audit = new EmbedBuilder().setColor(action === "accept" ? 0x2ecc71 : 0xe74c3c)
    .setTitle("MIRAGE | APPLICATION DECISION")
    .addFields(
      { name: "Applicant", value: app.discordId ? "<@" + app.discordId + ">" : (app.applicantName || "Unknown"), inline: true },
      { name: "Application", value: app.role || "Unknown", inline: true },
      { name: "Decision", value: app.status.toUpperCase(), inline: true },
      { name: "Reviewed by", value: interaction.user.tag, inline: false }
    ).setTimestamp();
  await log(interaction.guild, CFG.appLog, { embeds: [audit], allowedMentions: { parse: [] } });
  return interaction.editReply("Application **" + app.status + "**. " +
    (role ? "The role has been granted. " : "No role was granted. ") +
    "The applicant has been notified where DMs are available.");
}
async function openApplicationTicket(interaction, id, userId) {
  const app = apps[id];
  if (!interaction.inGuild() || interaction.guildId !== CFG.guild ||
      !staff(interaction.member, CFG.appStaff, interaction))
    return interaction.reply({ content: "You are not authorised to open applicant tickets.", flags: MessageFlags.Ephemeral });
  if (!app) return interaction.reply({ content: "Application record not found.", flags: MessageFlags.Ephemeral });
  if (app.status !== "pending") return interaction.reply({ content: "This application has already been decided.", flags: MessageFlags.Ephemeral });
  // Acknowledge before Discord API lookups so the interaction cannot expire.
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const member = await interaction.guild.members.fetch(userId).catch(() => null);
  if (!member) return interaction.editReply("The applicant must be a member of the Mirage Discord server before a private ticket can be opened.");
  const existing = Object.values(tickets).find(t => t.applicationId === id && t.status === "open");
  if (existing) {
    const channel = await interaction.guild.channels.fetch(existing.channel).catch(() => null);
    if (channel) return interaction.editReply("A follow-up ticket already exists: " + channel.toString());
  }
  const safeName = member.user.username.toLowerCase().replace(/[^a-z0-9-]/g, "").slice(0, 18) || "applicant";
  const permissions = [
    { id: interaction.guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] },
    { id: member.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.AttachFiles] },
    { id: interaction.client.user.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.ManageChannels, PermissionFlagsBits.AttachFiles] }
  ];
  if (CFG.ticketStaff) permissions.push({ id: CFG.ticketStaff, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.AttachFiles] });
  try {
    const channel = await interaction.guild.channels.create({
      name: "application-" + safeName,
      type: ChannelType.GuildText,
      parent: CFG.ticketCategory || undefined,
      permissionOverwrites: permissions,
      topic: "Mirage application follow-up • Applicant " + member.id + " • Application " + id
    });
    tickets[channel.id] = {
      channel: channel.id, guild: interaction.guildId, owner: member.id,
      status: "open", openedAt: new Date().toISOString(), claimedBy: null,
      applicationId: id, openedBy: interaction.user.id
    };
    app.discordId = member.id;
    app.followUpTicketId = channel.id;
    await save(appFile, apps, "app");
    await save(ticketFile, tickets, "ticket");
    const embed = new EmbedBuilder().setColor(0x3498db).setTitle("MIRAGE | APPLICATION FOLLOW-UP")
      .setDescription("Hello <@" + member.id + ">, the Mirage team has opened this private ticket to ask a few follow-up questions about your **" + app.role + "** application.\n\nPlease reply here when convenient.")
      .addFields({ name: "Application", value: app.role || "Unknown", inline: true },
        { name: "Minecraft Username", value: app.applicantName || "Not supplied", inline: true },
        { name: "Opened by", value: interaction.user.tag, inline: true })
      .setFooter({ text: "Mirage Productions • Application review" }).setTimestamp();
    await channel.send({
      content: (CFG.ticketStaff ? "<@&" + CFG.ticketStaff + "> " : "") + "<@" + member.id + ">",
      embeds: [embed], components: ticketButtons(),
      allowedMentions: { users: [member.id], roles: CFG.ticketStaff ? [CFG.ticketStaff] : [] }
    });
    await log(interaction.guild, CFG.ticketLog, { content: "Application follow-up ticket opened: " + channel.toString() + " for <@" + member.id + "> by " + interaction.user.tag + " • Application " + id, allowedMentions: { users: [member.id], parse: [] } });
    return interaction.editReply("Private application follow-up ticket created: " + channel.toString());
  } catch (e) {
    console.error("[applications] Follow-up ticket creation failed:", e);
    return interaction.editReply("I couldn't create the applicant ticket. Check the bot's channel permissions and configuration.");
  }
}

async function openTicket(interaction) {
  if (!interaction.inGuild() || interaction.guildId !== CFG.guild) return interaction.reply({ content: "Open tickets from the Mirage server.", flags: MessageFlags.Ephemeral });
  // Defer before checking Discord for an existing ticket.
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const current = Object.values(tickets).find(t => t.owner === interaction.user.id && t.guild === interaction.guildId && t.status === "open");
  if (current) {
    const ch = await interaction.guild.channels.fetch(current.channel).catch(() => null);
    if (ch) return interaction.editReply("You already have an open ticket: " + ch.toString());
    current.status = "closed";
  }
  const name = interaction.user.username.toLowerCase().replace(/[^a-z0-9-]/g, "").slice(0, 18) || "member";
  const permissions = [
    { id: interaction.guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] },
    { id: interaction.user.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.AttachFiles] },
    { id: interaction.client.user.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.ManageChannels, PermissionFlagsBits.AttachFiles] }
  ];
  if (CFG.ticketStaff) permissions.push({ id: CFG.ticketStaff, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.AttachFiles] });
  try {
    const ch = await interaction.guild.channels.create({
      name: "ticket-" + name, type: ChannelType.GuildText,
      parent: CFG.ticketCategory || undefined, permissionOverwrites: permissions,
      topic: "Mirage support ticket • Owner " + interaction.user.id
    });
    tickets[ch.id] = { channel: ch.id, guild: interaction.guildId, owner: interaction.user.id, status: "open", openedAt: new Date().toISOString(), claimedBy: null };
    await save(ticketFile, tickets, "ticket");
    const embed = new EmbedBuilder().setColor(0x3498db).setTitle("MIRAGE | SUPPORT TICKET")
      .setDescription("Hello <@" + interaction.user.id + ">, your ticket has been opened.\n\nPlease explain your enquiry clearly. A member of the Mirage team will respond as soon as possible.")
      .setFooter({ text: "Mirage Support • Official assistance" }).setTimestamp();
    await ch.send({ content: (CFG.ticketStaff ? "<@&" + CFG.ticketStaff + "> " : "") + "<@" + interaction.user.id + ">",
      embeds: [embed], components: ticketButtons(),
      allowedMentions: { users: [interaction.user.id], roles: CFG.ticketStaff ? [CFG.ticketStaff] : [] } });
    await log(interaction.guild, CFG.ticketLog, { content: "Ticket opened: " + ch.toString() + " by " + interaction.user.tag });
    return interaction.editReply("Your support ticket has been opened: " + ch.toString());
  } catch (e) {
    console.error("[tickets] Creation failed:", e);
    return interaction.editReply("I couldn't create your ticket. Please contact Mirage administration.");
  }
}
async function ticketAction(interaction, action) {
  if (!interaction.inGuild() || interaction.guildId !== CFG.guild)
    return interaction.reply({ content: "This action is only available in the Mirage server.", flags: MessageFlags.Ephemeral });
  if (action === "open") return openTicket(interaction);
  const ticket = tickets[interaction.channelId];
  if (!ticket || ticket.guild !== interaction.guildId) return interaction.reply({ content: "This is not a registered Mirage ticket.", flags: MessageFlags.Ephemeral });
  const isStaff = staff(interaction.member, CFG.ticketStaff, interaction);
  if (action === "claim") {
    if (!isStaff) return interaction.reply({ content: "Only Mirage support staff can claim tickets.", flags: MessageFlags.Ephemeral });
    if (ticket.claimedBy && ticket.claimedBy !== interaction.user.id)
      return interaction.reply({ content: "This ticket has already been claimed.", flags: MessageFlags.Ephemeral });
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    ticket.claimedBy = interaction.user.id;
    await save(ticketFile, tickets, "ticket");
    return interaction.editReply("Ticket claimed by " + interaction.user.toString() + ".");
  }
  if (action === "close") {
    if (!isStaff && interaction.user.id !== ticket.owner)
      return interaction.reply({ content: "Only the ticket owner or support staff can close this ticket.", flags: MessageFlags.Ephemeral });
    if (ticket.status === "closed") return interaction.reply({ content: "This ticket is already closed.", flags: MessageFlags.Ephemeral });
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    ticket.status = "closed";
    ticket.closedAt = new Date().toISOString();
    await save(ticketFile, tickets, "ticket");
    await interaction.channel.permissionOverwrites.edit(ticket.owner, { SendMessages: false }).catch(() => {});
    await interaction.channel.send({ embeds: [new EmbedBuilder().setColor(0xe74c3c).setTitle("MIRAGE | TICKET CLOSED")
      .setDescription("This ticket was closed by " + interaction.user.toString() + ". A staff member can reopen it if further assistance is required.")],
      components: [new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId("mirage_ticket:reopen").setLabel("Reopen ticket").setStyle(ButtonStyle.Success),
        new ButtonBuilder().setCustomId("mirage_ticket:delete").setLabel("Delete ticket").setStyle(ButtonStyle.Danger)
      )],
      allowedMentions: { users: [interaction.user.id] } });
    const history = await interaction.channel.messages.fetch({ limit: 100 }).catch(() => null);
    if (history && CFG.ticketLog) {
      const transcript = history.sort((a,b) => a.createdTimestamp-b.createdTimestamp).map(m =>
        "[" + new Date(m.createdTimestamp).toISOString() + "] " + m.author.tag + ": " + (m.content || "[attachment or embed]")
      ).join("\n\n").slice(0, 90000);
      await log(interaction.guild, CFG.ticketLog, { content: "Ticket transcript for <#" + interaction.channelId + ">.",
        files: [{ attachment: Buffer.from(transcript, "utf8"), name: "mirage-ticket-" + interaction.channelId + ".txt" }] });
    }
    await interaction.editReply("Ticket closed. A transcript has been sent to the configured log channel.");
    return;
  }
  if (action === "delete") {
    if (!isStaff) return interaction.reply({ content: "Only Mirage support staff can delete tickets.", flags: MessageFlags.Ephemeral });
    if (ticket.status !== "closed") return interaction.reply({ content: "Close the ticket before deleting it. This ensures the conversation is archived first.", flags: MessageFlags.Ephemeral });
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const history = await interaction.channel.messages.fetch({ limit: 100 }).catch(() => null);
    if (history && CFG.ticketLog) {
      const transcript = history.sort((a,b) => a.createdTimestamp-b.createdTimestamp).map(m =>
        "[" + new Date(m.createdTimestamp).toISOString() + "] " + m.author.tag + ": " + (m.content || "[attachment or embed]")
      ).join("\n\n").slice(0, 90000);
      await log(interaction.guild, CFG.ticketLog, {
        content: "Final transcript before deletion of ticket <#" + interaction.channelId + "> (owner ID: " + ticket.owner + ").",
        files: [{ attachment: Buffer.from(transcript, "utf8"), name: "mirage-ticket-final-" + interaction.channelId + ".txt" }]
      });
    }
    await log(interaction.guild, CFG.ticketLog, {
      content: "Ticket #" + interaction.channel.name + " was permanently deleted by " + interaction.user.tag + " (owner ID: " + ticket.owner + ").",
      allowedMentions: { parse: [] }
    });
    ticket.status = "deleted";
    ticket.deletedAt = new Date().toISOString();
    ticket.deletedBy = interaction.user.id;
    await save(ticketFile, tickets, "ticket");
    await interaction.editReply("The ticket has been archived and will now be deleted.");
    await interaction.channel.delete("Mirage support ticket deleted by " + interaction.user.tag).catch(e => {
      console.error("[tickets] Channel deletion failed:", e);
    });
    return;
  }
  if (action === "reopen") {
    if (!isStaff) return interaction.reply({ content: "Only Mirage support staff can reopen tickets.", flags: MessageFlags.Ephemeral });
    if (ticket.status !== "closed") return interaction.reply({ content: "This ticket is already open.", flags: MessageFlags.Ephemeral });
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    ticket.status = "open"; ticket.closedAt = null;
    await save(ticketFile, tickets, "ticket");
    await interaction.channel.permissionOverwrites.edit(ticket.owner, { ViewChannel: true, SendMessages: true, ReadMessageHistory: true, AttachFiles: true }).catch(() => {});
    return interaction.editReply("Ticket reopened by " + interaction.user.toString() + ".");
  }
}
const workflowCommands = [
  new SlashCommandBuilder().setName("ticket-panel").setDescription("Post the Mirage support ticket panel.")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
];
function registerWorkflow(client) {
  const processingApplications = new Set();

  async function handleApplicationMessage(message) {
    if (!CFG.appChannel || message.guildId !== CFG.guild || message.channelId !== CFG.appChannel || !message.embeds?.length) return;
    const embed = message.embeds[0];
    const title = String(embed.title || "");
    if (!title.startsWith("📨 New Application — ")) return;
    if (processingApplications.has(message.id)) return;
    processingApplications.add(message.id);
    try {
      const fields = Object.fromEntries((embed.fields || []).map(f => [f.name, f.value]));
      const role = String(fields.Role || title.split("—").slice(1).join("—").trim());
      if (!apps[message.id]) {
        apps[message.id] = {
          messageId: message.id, channelId: message.channelId, role,
          applicantName: fields["Minecraft Username"] || "Applicant",
          discordId: null, discordUsername: fields.Discord || null, fields,
          status: "pending", submittedAt: message.createdAt.toISOString()
        };
        await save(appFile, apps, "app");
      }

      // Recover a review card if the bot missed the original event or its reply.
      let review = apps[message.id].reviewMessageId
        ? await message.channel.messages.fetch(apps[message.id].reviewMessageId).catch(() => null)
        : null;
      if (review && review.components?.length) return;

      const payload = {
        embeds: [EmbedBuilder.from(embed).setFooter({ text: "Mirage Productions • Awaiting review" })],
        components: appButtons(message.id),
        allowedMentions: { parse: [] }
      };
      if (review) await review.edit(payload);
      else review = await message.reply(payload);
      apps[message.id].reviewMessageId = review.id;
      await save(appFile, apps, "app");
      console.log("[applications] Review controls ready for application " + message.id);
    } catch (e) {
      console.error("[applications] Could not process application message " + message.id + ":", e);
    } finally {
      processingApplications.delete(message.id);
    }
  }

  client.once(Events.ClientReady, async () => {
    try {
      apps = await load(appFile);
      tickets = await load(ticketFile);
      console.log("[workflow] Application and ticket records loaded.");
    } catch (e) {
      console.error("[workflow] Database load failed:", e);
      return;
    }
    if (!CFG.appChannel) {
      console.error("[workflow] APPLICATION_REVIEW_CHANNEL_ID is missing; application reviews cannot be routed.");
      return;
    }
    try {
      const channel = await client.channels.fetch(CFG.appChannel);
      if (!channel || channel.guildId !== CFG.guild || !channel.isTextBased()) {
        console.error("[workflow] APPLICATION_REVIEW_CHANNEL_ID does not point to a text channel in GUILD_ID.");
        return;
      }
      console.log("[workflow] Application review channel connected: #" + channel.name + " (" + channel.id + ").");
      const recent = await channel.messages.fetch({ limit: 100 });
      const pending = [...recent.values()].sort((a, b) => a.createdTimestamp - b.createdTimestamp);
      for (const message of pending) await handleApplicationMessage(message);
      console.log("[workflow] Checked " + pending.length + " recent review-channel messages for missing application controls.");
    } catch (e) {
      console.error("[workflow] Could not inspect the application review channel. Check View Channel, Read Message History and Send Messages permissions:", e);
    }
  });

  client.on(Events.MessageCreate, async message => {
    if (!CFG.appChannel || message.guildId !== CFG.guild || message.channelId !== CFG.appChannel) return;
    if (message.webhookId || message.embeds?.length) {
      console.log("[applications] Received a new message in the configured review channel (webhook=" + Boolean(message.webhookId) + ", embeds=" + (message.embeds?.length || 0) + ").");
    }
    await handleApplicationMessage(message);
  });
  client.on(Events.InteractionCreate, async interaction => {
    try {
      if (interaction.isModalSubmit() && interaction.customId.startsWith("mirage_app_decision_modal:")) {
        const parts = interaction.customId.slice("mirage_app_decision_modal:".length).split(":");
        const action = parts.shift();
        const id = parts.join(":");
        if (!["accept", "decline", "ticket"].includes(action))
          return interaction.reply({ content: "Invalid application action.", flags: MessageFlags.Ephemeral });
        const userId = interaction.fields.getTextInputValue("discord-user-id").trim();
        if (!/^\d{17,20}$/.test(userId))
          return interaction.reply({ content: "Enter a valid Discord User ID (17–20 digits).", flags: MessageFlags.Ephemeral });
        if (!apps[id]) return interaction.reply({ content: "Application record not found.", flags: MessageFlags.Ephemeral });
        if (action === "ticket") return await openApplicationTicket(interaction, id, userId);
        apps[id].discordId = userId;
        // decide() acknowledges before doing any asynchronous work and persists the decision.
        return await decide(interaction, action, id);
      }
      if (interaction.isButton()) {
        const parts = interaction.customId.split(":");
        if (parts[0] === "mirage_app" && ["accept", "decline", "ticket"].includes(parts[1])) {
          const modal = new ModalBuilder().setCustomId("mirage_app_decision_modal:" + parts[1] + ":" + parts.slice(2).join(":"))
            .setTitle(parts[1] === "accept" ? "Accept Mirage application" : parts[1] === "decline" ? "Decline Mirage application" : "Open applicant follow-up ticket");
          const input = new TextInputBuilder().setCustomId("discord-user-id").setLabel("Applicant Discord User ID")
            .setPlaceholder("Right-click the member in Discord and select Copy User ID")
            .setStyle(TextInputStyle.Short).setMinLength(17).setMaxLength(20).setRequired(true);
          modal.addComponents(new ActionRowBuilder().addComponents(input));
          return await interaction.showModal(modal);
        }
        if (parts[0] === "mirage_ticket") return await ticketAction(interaction, parts[1]);
      }
      if (interaction.isChatInputCommand() && interaction.commandName === "ticket-panel") {
        if (!interaction.inGuild() || interaction.guildId !== CFG.guild || !interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild))
          return interaction.reply({ content: "You need Manage Server permission to post the ticket panel.", flags: MessageFlags.Ephemeral });
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        await interaction.channel.send({
          embeds: [new EmbedBuilder().setColor(0x3498db).setTitle("MIRAGE | SUPPORT")
            .setDescription("Need assistance from the Mirage team?\n\nOpen a private support ticket using the button below. Please provide a clear description of your enquiry.")],
          components: [new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId("mirage_ticket:open").setLabel("Open a ticket").setStyle(ButtonStyle.Primary))]
        });
        return interaction.editReply("The Mirage support panel has been posted.");
      }
    } catch (e) {
      console.error("[workflow] Interaction failed:", e);
      if (interaction.isRepliable()) {
        const message = "The action could not be completed. Please contact Mirage administration.";
        if (interaction.deferred) await interaction.editReply(message).catch(() => {});
        else if (!interaction.replied) await interaction.reply({ content: message, flags: MessageFlags.Ephemeral }).catch(() => {});
      }
    }
  });
}
module.exports = { workflowCommands, registerWorkflow };
