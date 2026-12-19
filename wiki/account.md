---
type: how-to
title: Account administration
description: Run JobSync account commands from the server to set up an administrator, create accounts and restore access.
feature: account
tags: [operator, administrator, accounts, password reset, setup secret]
status: stable
---

# Account administration

## How do I set up a new installation?

A new installation has no accounts and registration is closed. Run `setup-secret` on the server first (see the next answer for how to run commands), then open the app: it sends you to `/setup`. Enter the secret within one hour with your name, email and a password of at least 15 characters. That account becomes the administrator, setup closes for good and registration stays closed.

Run `setup-secret` before anything else, and use `create-user` only after setup. Accounts made by `create-user` leave setup pending, so `/` keeps sending visitors to `/setup` until an administrator completes it.

## How do I open or close registration?

Registration is closed by default: the sign-in page shows no **Create Account** tab and `/signup` sends visitors back to sign-in. An administrator can open it in **Settings → Administration** with **Allow anyone to create an account**. Anyone who can reach the server can then create an account and use its shared AI credentials, so to add one person, run `create-user` on the server instead. Turn the switch off to close registration again; a signup already in progress fails with `Registration is closed.`

Setting `DISABLE_REGISTRATION=true` in the server's `.env` keeps registration closed whatever the switch says, and disables the switch. It never opens registration.

## How do I run account commands on the server?

Run the account command inside the JobSync container. For example, list accounts with:

```sh
docker exec -it jobsync_app node scripts/dist/accounts.js list-users
```

Replace `list-users` with one of the commands below. In a development checkout, use `npx tsc -p scripts/tsconfig.json && node --env-file=.env scripts/dist/accounts.js <command>`.

- `setup-secret` prints a one-time secret and its expiry. Open `/setup` to use it within one hour. Issuing another secret replaces the previous one. Issuance stops when setup is complete.
- `list-users` shows email, name, creation date and administrator status for each account.
- `make-admin <email>` gives an existing account administrator access.
- `create-user` prompts for an email, a name and a starting password. It creates an ordinary account with its defaults even when registration is closed. The password and confirmation are hidden. Give the new user their starting password privately.
- `reset-password <email>` prompts for a new password and confirmation. It signs out existing sessions, clears the recovery key and reports how many personal access tokens it deleted. At next sign-in, the user should set up a new recovery key and replace any tokens their integrations need. After account creation or reset, an existing sign-in lock expires within 15 minutes.
- `lock-user <email>` revokes the same credentials as a reset and replaces the password with a random one that nobody receives. Account data is preserved.

## How do I take an unwanted account out of use?

Run `list-users` to identify the account by email, then run `lock-user <email>` from the server. This preserves the account's data while revoking its sessions, password, recovery key and personal access tokens. To give its owner access again, run `reset-password <email>` and pass the new password to them privately.
