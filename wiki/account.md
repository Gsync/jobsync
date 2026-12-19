---
type: how-to
title: Account administration
description: Run JobSync account commands from the server to set up an administrator, create accounts and restore access.
feature: account
tags: [operator, administrator, accounts, password reset, setup secret]
status: stable
---

# Account administration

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
