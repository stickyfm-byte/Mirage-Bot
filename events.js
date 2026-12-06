const {
  EmbedBuilder, Events, MessageFlags, PermissionFlagsBits, SlashCommandBuilder,
} = require("discord.js");

const CONFIG = {
  token: process.env.GITHUB_TOKEN || "",
  repo: process.env.GITHUB_REPO || "stickyfm-byte/mirage",
  branch: process.env.GITHUB_BRANCH || "main",
  file: process.env.GITHUB_CONTENT_FILE || "content.json",
  roleId: process.env.EVENTS_ROLE_ID || "",
  siteUrl: (process.env.SITE_URL || "https://miragesmp.org").replace(/\/$/, ""),
};

const SECTIONS = [
  { name: "Current events", value: "current" },
  { name: "Future events", value: "future" },
  { name: "Previous events", value: "previous" },
];
const SECTION_NAME = Object.fromEntries(SECTIONS.map(s => [s.value, s.name]));
const COMMANDS = new Set(["event-notice", "event-move", "event-remove"]);

const sectionOption = option =>
  option.setName("section").setDescription("Which part of the Events page").setRequired(true).addChoices(...SECTIONS);

const eventCommands = [
  new SlashCommandBuilder()
    .setName("event-notice")
    .setDescription("Add an event to the Mirage website.")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addStringOption(sectionOption)
    .addStringOption(o => o.setName("title").setDescription("Event title").setMaxLength(100).setRequired(true))
    .addStringOption(o => o.setName("description").setDescription("What the event is. Type \\n for a new line.").setMaxLength(1500).setRequired(true))
    .addStringOption(o => o.setName("date").setDescription("When it happens, e.g. Sat 14 Dec, 8pm GMT").setMaxLength(60))
    .addStringOption(o => o.setName("location").setDescription("Where it happens").setMaxLength(80))
    .addStringOption(o => o.setName("link").setDescription("A link for more info (https://...)").setMaxLength(300))
    .addStringOption(o => o.setName("link-label").setDescription("Text for the link button").setMaxLength(40)),
  new SlashCommandBuilder()
    .setName("event-move")
    .setDescription("Move an event to a different section of the website.")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addStringOption(o => o.setName("event").setDescription("The event to move").setAutocomplete(true).setRequired(true))
    .addStringOption(sectionOption),
  new SlashCommandBuilder()
    .setName("event-remove")
    .setDescription("Remove an event from the Mirage website.")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addStringOption(o => o.setName("event").setDescription("The event to remove").setAutocomplete(true).setRequired(true)),
];

/* ---------------- GitHub ---------------- */

async function github(method, route, body) {
  const res = await fetch(`https://api.github.com/repos/${CONFIG.repo}/${route}`, {
    method,
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${CONFIG.token}`,
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "mirage-bot",
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  let data = null;
  try { data = await res.json(); } catch {}
  if (!res.ok) {
    const error = new Error(data?.message || `GitHub error ${res.status}`);
    error.status = res.status;
    throw error;
  }
  return data;
}

async function readContent() {
  const file = await github("GET", `contents/${CONFIG.file}?ref=${encodeURIComponent(CONFIG.branch)}`);
  return { sha: file.sha, data: JSON.parse(Buffer.from(file.content, "base64").toString("utf8")) };
}

let queue = Promise.resolve();

// Re-reads the file, applies one change, and commits it. Edits run one at a time, and
// retry if the editor or another command saved in between.
function editEvents(change, message) {
  const run = async () => {
    for (let attempt = 1; ; attempt++) {
      const { sha, data } = await readContent();
      data.events = Object.assign({ title: "Events", text: "", items: [] }, data.events);
      if (!Array.isArray(data.events.items)) data.events.items = [];
      const result = change(data.events.items);
      try {
        await github("PUT", `contents/${CONFIG.file}`, {
          message,
          content: Buffer.from(JSON.stringify(data, null, 2) + "\n").toString("base64"),
          sha,
          branch: CONFIG.branch,
        });
        return result;
      } catch (error) {
        if (![409, 422].includes(error.status) || attempt >= 3) throw error;
      }
    }
  };
  const job = queue.then(run, run);
  queue = job.catch(() => {});
  return job;
}

/* ---------------- helpers ---------------- */

const clean = (value, max) => String(value ?? "").replace(/\\n/g, "\n").trim().slice(0, max);

function cleanLink(value) {
  const text = String(value ?? "").trim();
  if (!text) return "";
  try {
    const url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
    return ["http:", "https:"].includes(url.protocol) ? url.href : null;
  } catch {
    return null;
  }
}

function canManage(interaction) {
  if (!interaction.inGuild()) return false;
  if (interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) return true;
  return Boolean(CONFIG.roleId && interaction.member?.roles?.cache?.has(CONFIG.roleId));
}

const reply = (interaction, content) => interaction.editReply({ content, allowedMentions: { parse: [] } });

let titleCache = { at: 0, items: [] };

async function autocomplete(interaction) {
  if (!canManage(interaction) || !CONFIG.token) return interaction.respond([]);
  if (Date.now() - titleCache.at > 20_000) {
    const { data } = await readContent();
    titleCache = { at: Date.now(), items: data.events?.items || [] };
  }
  const typed = interaction.options.getFocused().toLowerCase();
  const choices = titleCache.items
    .filter(item => item.title && item.title.toLowerCase().includes(typed))
    .slice(0, 25)
    .map(item => ({
      name: `${SECTION_NAME[item.section]?.replace(" events", "") || "?"}: ${item.title}`.slice(0, 100),
      value: item.id,
    }));
  return interaction.respond(choices);
}

/* ---------------- handlers ---------------- */

async function handle(interaction) {
  if (!canManage(interaction)) {
    return interaction.reply({ content: "You need **Manage Server** permission to change events.", flags: MessageFlags.Ephemeral });
  }
  if (!CONFIG.token) {
    return interaction.reply({ content: "Website editing isn't set up yet. Add `GITHUB_TOKEN` to the bot's environment.", flags: MessageFlags.Ephemeral });
  }
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const section = interaction.options.getString("section");
  const who = interaction.user.tag;
  const live = `It will show on ${CONFIG.siteUrl}/events/ in about a minute.`;

  try {
    if (interaction.commandName === "event-notice") {
      const link = cleanLink(interaction.options.getString("link"));
      if (link === null) return reply(interaction, "That link doesn't look right. Use a full address like https://example.com.");
      const item = {
        id: "e" + Math.random().toString(36).slice(2, 9),
        section,
        title: clean(interaction.options.getString("title", true), 100),
        description: clean(interaction.options.getString("description", true), 1500),
        date: clean(interaction.options.getString("date"), 60),
        location: clean(interaction.options.getString("location"), 80),
        link,
        linkLabel: clean(interaction.options.getString("link-label"), 40),
      };
      if (!item.title || !item.description) return reply(interaction, "Please give the event a title and description.");
      await editEvents(items => { items.unshift(item); }, `Add event "${item.title}" via Mirage Bot`);
      titleCache.at = 0;
      console.log(`[events] ${who} added "${item.title}" to ${section}.`);

      const embed = new EmbedBuilder()
        .setColor(0x65eaff)
        .setTitle("Event added")
        .setDescription(`**${item.title}**\n${item.description.slice(0, 300)}`)
        .addFields({ name: "Section", value: SECTION_NAME[section], inline: true });
      if (item.date) embed.addFields({ name: "Date", value: item.date, inline: true });
      if (item.location) embed.addFields({ name: "Location", value: item.location, inline: true });
      embed.setFooter({ text: live });
      return interaction.editReply({ embeds: [embed], allowedMentions: { parse: [] } });
    }

    const id = interaction.options.getString("event", true);

    if (interaction.commandName === "event-move") {
      const found = await editEvents(items => {
        const item = items.find(entry => entry.id === id);
        if (item) item.section = section;
        return item;
      }, "Move event via Mirage Bot");
      titleCache.at = 0;
      if (!found) return reply(interaction, "I couldn't find that event. It may already have been removed.");
      console.log(`[events] ${who} moved "${found.title}" to ${section}.`);
      return reply(interaction, `Moved **${found.title}** to **${SECTION_NAME[section]}**. ${live}`);
    }

    if (interaction.commandName === "event-remove") {
      const removed = await editEvents(items => {
        const index = items.findIndex(entry => entry.id === id);
        return index === -1 ? null : items.splice(index, 1)[0];
      }, "Remove event via Mirage Bot");
      titleCache.at = 0;
      if (!removed) return reply(interaction, "I couldn't find that event. It may already have been removed.");
      console.log(`[events] ${who} removed "${removed.title}".`);
      return reply(interaction, `Removed **${removed.title}** from the website. It will disappear in about a minute.`);
    }
  } catch (error) {
    console.error("[events] Website update failed:", error);
    const hint = error.status === 401 || error.status === 403
      ? "The bot's GitHub token was rejected."
      : "The website couldn't be updated. Try again in a moment.";
    return reply(interaction, hint);
  }
}

function registerEvents(client) {
  client.on(Events.InteractionCreate, async interaction => {
    try {
      if (interaction.isAutocomplete() && ["event-move", "event-remove"].includes(interaction.commandName)) {
        return await autocomplete(interaction);
      }
      if (interaction.isChatInputCommand() && COMMANDS.has(interaction.commandName)) {
        return await handle(interaction);
      }
    } catch (error) {
      console.error("[events] Interaction error:", error);
      if (interaction.isAutocomplete()) return interaction.respond([]).catch(() => {});
      const message = { content: "Something went wrong. Please try again.", flags: MessageFlags.Ephemeral };
      if (interaction.deferred) interaction.editReply(message.content).catch(() => {});
      else if (!interaction.replied) interaction.reply(message).catch(() => {});
    }
  });
}

module.exports = { eventCommands, registerEvents };
