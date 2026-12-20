---
type: how-to
title: Account administration
description: Change your password, set up a recovery key and sign out other devices, and run account commands from the server to set up an administrator, create accounts and restore access.
feature: account
tags: [operator, administrator, accounts, password reset, setup secret, recovery key, change password, sessions]
status: stable
---

# Account administration

## How do I change my password?

Open **Settings → Security** and fill in **Change password** with your current password and a new one of at least 15 characters, typed twice. A passphrase of several words works well. Changing your password signs out every other browser and device, while this one stays signed in. Personal access tokens keep working.

If you have no recovery key yet, **Generate a recovery key** is switched on, and the new key appears once the password is changed. If you already have one, switch on **Replace my recovery key** to get a new one at the same time; otherwise your existing key stays valid. In the rare case the page says `Password changed. Sign in again.`, save any key it shows first, then sign in with your new password.

## What is a recovery key and how do I set one up?

A recovery key lets you reset a forgotten password yourself, without the server operator. It looks like `XXXX-XXXX-XXXX-XXXX`. Open **Settings → Security**, choose **Generate recovery key** under **Recovery key**, and confirm with your current password. The key is shown only once: copy it or use **Download .txt**, and keep it somewhere safe, such as a password manager. JobSync stores only a fingerprint of the key, so nobody can show it to you again.

After sign-in, JobSync opens **Settings → Security** while you have no key. The page then shows when your key was created. **Regenerate recovery key** issues a new one and the old key stops working; your sessions stay signed in. If you lose your key, generate a new one while you are signed in, or ask your server operator to reset your password.

## I forgot my password. How do I get back in?

Choose **Forgot password?** on the sign-in page and enter your account email, your saved recovery key and a new password of at least 15 characters. Confirm the password and choose **Reset password**. If you have no key, ask your server operator to run `reset-password <email>`.

Recovery signs out every session, uses up the recovery key and deletes your personal access tokens. Sign in with your new password to generate a new key in **Settings → Security**. Recreate any tokens your integrations need in **Settings → Access Tokens**.

## How do I sign out my other devices?

Open **Settings → Security** and enter your current password under **Sign out other sessions**. Every other browser and device is signed out at its next request, and this one stays signed in. Your password, recovery key and personal access tokens do not change. To stop an integration that uses a token, revoke the token in **Settings → Access Tokens**.

## How do I set up a new installation?

Open JobSync and create the administrator account at `/setup` with your name, email and a password of at least 15 characters. By default, you need no secret and have no time limit. Once you finish, setup closes permanently and registration stays closed.

**Anyone who can reach an unfinished installation can claim it by default.** Keep it private until you finish, or set `REQUIRE_SETUP_SECRET=true` in `.env` before starting the container. With protection enabled, run `docker exec -it jobsync_app node scripts/dist/accounts.js setup-secret` on the server and enter the secret on the setup form within one hour. You can generate another if it expires.

Use `create-user` only after setup. Accounts made by that command leave setup pending.

## What happens to existing accounts when I upgrade?

Keep signing in with your existing account. The upgrade that introduces administrator accounts skips setup when users already exist and closes public registration by default. If you see setup after an upgrade, check that JobSync is connected to the original database before creating an account.

If there's exactly one account, it becomes the administrator during this upgrade. If registration was public, verify that the account is yours before updating. With multiple accounts, the upgrade leaves roles unchanged. Run `list-users` on the server and use `make-admin <email>` to choose an administrator.

## How do I open or close registration?

Registration is closed by default: the sign-in page shows no **Create Account** tab and `/signup` sends visitors back to sign-in. An administrator can open it in **Settings → Administration** with **Allow anyone to create an account**. Anyone who can reach the server can then create an account and use its shared AI credentials, so to add one person, run `create-user` on the server instead. Turn the switch off to close registration again; a signup already in progress fails with `Registration is closed.`

Setting `DISABLE_REGISTRATION=true` in the server's `.env` keeps registration closed whatever the switch says, and disables the switch. It never opens registration.

## Can several people use JobSync at the same time?

Yes, but with limits: JobSync supports a small number of users, and requests that arrive at the same moment can slow it down or occasionally fail. Each person's jobs, resumes and settings stay separate. A few things to expect:

- Accounts that use the same AI server, by default the server's Ollama or API keys, share it, so their requests wait their turn. Responses slow down when several people use AI at once, especially with a local model.
- Scheduled automations from every account run one after another, so with many automations yours may start later than the hour you chose.
- On one account, MCP clients, the browser extension and API scripts share one limit of 100 requests an hour.
- If two changes to the same job's status land at the same moment, for example from the app and an MCP client, one can fail. Try it again.
- If you save settings, daily goals or AI chat from two browser tabs at once, only the last save is kept.
- Run one JobSync app container per database. Each container checks for duplicate jobs only among its own saves, so a second container on the same database can save the same job twice.

## How do I run account commands on the server?

Run the account command inside the JobSync container. For example, list accounts with:

```sh
docker exec -it jobsync_app node scripts/dist/accounts.js list-users
```

Replace `list-users` with one of the commands below. In a development checkout, use `npx tsc -p scripts/tsconfig.json && node --env-file=.env scripts/dist/accounts.js <command>`.

- `setup-secret` prints a one-time secret and its expiry when `REQUIRE_SETUP_SECRET=true` and setup is pending. Open `/setup` to use it within one hour. Issuing another secret replaces the previous one.
- `list-users` shows email, name, creation date and administrator status for each account.
- `make-admin <email>` gives an existing account administrator access.
- `create-user` prompts for an email, a name and a starting password. It creates an ordinary account with its defaults even when registration is closed. The password and confirmation are hidden. Give the new user their starting password privately.
- `reset-password <email>` prompts for a new password and confirmation. It signs out existing sessions, clears the recovery key and reports how many personal access tokens it deleted. At next sign-in, the user should set up a new recovery key and replace any tokens their integrations need. After account creation or reset, an existing sign-in lock expires within 15 minutes.
- `lock-user <email>` revokes the same credentials as a reset and replaces the password with a random one that nobody receives. Account data is preserved.

## How do I take an unwanted account out of use?

Run `list-users` to identify the account by email, then run `lock-user <email>` from the server. This preserves the account's data while revoking its sessions, password, recovery key and personal access tokens. To give its owner access again, run `reset-password <email>` and pass the new password to them privately.
