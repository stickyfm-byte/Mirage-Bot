# Mirage Bot

A starter Discord bot for Mirage SMP using Node.js and discord.js.

## Requirements

- Node.js 20 or newer
- A Discord application and bot from the Discord Developer Portal
- Bot invited with the `bot` and `applications.commands` scopes
- Bot role placed above the `Verified` role

## Setup

1. Copy `.env.example` to `.env`.
2. Fill in the IDs and token in `.env`.
3. Open a terminal in this folder and run:

   ```bash
   npm install discord.js dotenv
   npm start
   ```

4. Try `/link` and `/verify` in your Discord server.

## Important limitation

`/verify` checks only whether a member has the `Trusted` role, then grants `Verified`. It does **not** verify Minecraft ownership. `/link` is an informational placeholder until a Minecraft plugin or another trusted verification method is connected.

Never commit `.env` or share your bot token. If a token is exposed, reset it in the Discord Developer Portal.


## Actor agreement system

The bot includes a separate Actor agreement workflow. When the configured Actor role is assigned, the bot removes it temporarily, gives the member **Pending Actor**, and privately sends both Mirage Actor documents. The Pending Actor role is removed and the Actor role is restored only after the member selects **I Agree**. Members who decline have neither role until an administrator re-enables the agreement.

Add this environment variable to your hosting panel:

- `ACTOR_ROLE_ID` — the Discord ID of the Actor role.
- `PENDING_ACTOR_ROLE_ID` — the Discord ID of the Pending Actor role (create this role in Discord first).

Optional:

- `ACTOR_AGREEMENT_VERSION` — agreement version recorded for each acceptance (defaults to `1.0`). Increase this when actors must accept a materially updated agreement.

Administrator commands (requires **Manage Server**):

- `/actor-agreement-status` — check your status; administrators may specify another member.
- `/actor-agreement-resend` — resend an agreement that is still pending.
- `/actor-agreement-enable` — allow a member who declined to respond again and send them a fresh agreement.

A declined member cannot restore the Actor role by having it manually reassigned. An administrator must first use `/actor-agreement-enable`. Agreement records are stored in `data/actor-agreement.json`.

Place the bot's highest role above both the Actor and Pending Actor roles and ensure it has **Manage Roles** permission. Members must be able to receive direct messages from the server.


## Opt-in bot DM history

The bot includes an administrator-only `/chat-history user:@Member` command. It displays up to the 15 most recent text messages that a member has sent to the bot in DMs. The bot stores at most the latest 100 text messages per consenting user. Server-channel messages and attachments are not recorded by this feature.

**Discord Developer Portal requirement:** enable **Message Content Intent** under your bot's Privileged Gateway Intents. The bot also requests the Direct Messages gateway intent. Without Message Content Intent, Discord will not provide the DM text needed by this feature.

Recording is opt-in. On first contact, the bot explains the feature and asks the user to send `START` to display the consent buttons. Messages are only saved after the user selects **I Agree**. Selecting **I Do Not Agree** leaves recording disabled.

Users can send:
- `STOP` — stop recording future messages. Previously stored history remains.
- `DELETE` — delete their stored history and turn recording off.
- `START` — review the notice and opt in again.

Only members with the Discord **Administrator** permission can use `/chat-history`. Results are sent ephemerally. Store the bot's `data/` directory securely on persistent hosting storage, restrict access to it, and establish an appropriate retention policy for your community.


## DatHost Minecraft console bridge

The bot can mirror a DatHost server console into a private Discord text channel and forward authorised messages from that channel to the Minecraft server.

Add these environment variables to the bot host:

- `DATHOST_EMAIL` — DatHost account email used for API authentication.
- `DATHOST_PASSWORD` — DatHost account password. Keep this secret and never commit it.
- `DATHOST_SERVER_ID` — the Minecraft server's DatHost ID.
- `DATHOST_CONSOLE_CHANNEL_ID` — ID of the private Discord text channel used as the console.
- `DATHOST_CONSOLE_ROLE_ID` — ID of the role permitted to send console commands.
- `GUILD_ID` — the Discord server ID (already required by the bot).

The bridge polls the DatHost console every five seconds and posts new output in Discord. Send a command as a normal message in the configured channel; a leading slash is optional. Commands are limited to one line and 500 characters, and each user has a short command cooldown. Members with Discord Administrator permission can also use the console.

**Discord setup:** enable the bot's **Message Content Intent** in the Developer Portal. The bot needs View Channel, Send Messages, Read Message History and Add Reactions in the console channel. The configured console role should be assigned only to trusted server operators. Keep the channel private; console output can contain player names, IP addresses, plugin diagnostics or other operational information.

**DatHost API:** the bridge uses DatHost's documented console backlog and send-line endpoints. DatHost API credentials are stored only as hosting environment variables, not in the repository. If the DatHost account or server does not expose the API console endpoints for the Minecraft server, the bridge will report the API error in the bot host logs and Discord.

Start the bot using `npm start` so the preload bridge is loaded. Restart the bot after setting the environment variables.


## Website events (`/event-notice`)

Administrators can post to the Events page on the Mirage website straight from Discord. The bot edits `content.json` in the website's GitHub repository, so the same events also appear in **Mirage Access** under *Events*.

- `/event-notice` — add an event. Choose the **section** (Current, Future or Previous), then fill in the title and description. Date, location, link and link label are optional. Type `\n` in the description for a new line.
- `/event-move` — move an existing event to another section (pick it from the list as you type).
- `/event-remove` — remove an event.

Add these environment variables to your hosting panel:

- `GITHUB_TOKEN` — a fine-grained personal access token limited to the website repository with **Contents: Read and write**. Treat it like a password and never commit it.

Optional:

- `GITHUB_REPO` — defaults to `stickyfm-byte/mirage`.
- `GITHUB_BRANCH` — defaults to `main`.
- `EVENTS_ROLE_ID` — a role that may use these commands in addition to people with **Manage Server**. Also allow the commands for that role under *Server Settings → Integrations*.
- `SITE_URL` — defaults to `https://miragesmp.org`.

Changes appear on the website about a minute after the command, once the site finishes redeploying. If you have **Mirage Access** open while the bot posts an event, reload it before publishing so you don't overwrite the new event.


## Application review and support tickets

The bot can add interactive review controls to new applications sent by the existing Mirage website form webhook. Configure the application review channel to the channel where `submit-application.php` posts its webhook embeds.

Required environment variables:

- `APPLICATION_REVIEW_CHANNEL_ID` — Discord channel ID receiving website application webhook messages.
- `APPLICATION_ROLE_MAP` — JSON object mapping exact application names to Discord role IDs, for example `{"Actor":"ROLE_ID","Trusted":"ROLE_ID","Builder":"ROLE_ID","Script Writer":"ROLE_ID","Moderator":"ROLE_ID"}`.
- `APPLICATION_STAFF_ROLE_ID` — optional role allowed to accept or decline applications. Defaults to the configured `MODERATOR_ROLE_ID`; members with Manage Server can also review.
- `APPLICATION_LOG_CHANNEL_ID` — optional private channel for application decision records.
- `TICKET_STAFF_ROLE_ID` — role allowed to see and respond to tickets, claim them and reopen closed tickets.
- `TICKET_CATEGORY_ID` — optional category under which ticket channels are created.
- `TICKET_LOG_CHANNEL_ID` — optional private channel for ticket events and closure transcripts.

After setting these variables and restarting the bot, new website application webhook submissions in the configured channel receive a separate Mirage Bot review card with **Accept** and **Decline** buttons. Both **Accept** and **Decline** open a short form asking the reviewer for the applicant's Discord User ID; this is necessary because the public form currently collects a Discord username rather than a unique user ID. **Accept** grants the mapped role and sends the applicant a Mirage Bot DM. **Decline** grants no role and sends a decision DM. Decisions are stored in `data/applications.json`. Older submissions are not automatically imported; only new submissions received after the bot is configured get review cards.

Use `/ticket-panel` (Manage Server) to post the support panel. Members can open one private ticket at a time. Staff can claim tickets; the ticket owner or staff can close them; staff can reopen them. Closed ticket transcripts are sent to the configured ticket log channel. Ticket records are stored in `data/tickets.json`.

The bot requires **Manage Channels** to create ticket channels, **Manage Roles** to grant application roles, and access to the application webhook channel (View Channel, Read Message History and Send Messages). Enable **Guild Messages** and **Message Content Intent** in the Discord Developer Portal. Place the bot's highest role above every role listed in `APPLICATION_ROLE_MAP`. Keep the application review, ticket category and ticket log channels private and restrict access to authorised staff.
