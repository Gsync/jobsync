---
type: how-to
title: Browser Extension
description: Matching the job posting you are viewing to your resume and saving it to your own JobSync with the browser extension — connecting it with an access token, match scores, saved and blocked checks, and fixing a failed connection test.
feature: api
tags: [browser extension, chrome, save job, match score, lookup, side panel, access token, connection test, duplicate, integration]
aliases: [chrome extension, jobsync extension, save posting, clip job, browser add-on]
status: stable
stale_after: 2027-11-15
---

# Browser Extension

## What does the browser extension do?

It scores the job posting you are looking at against your resume and saves it to your own JobSync. Click the extension's toolbar icon on a job page and a side panel opens with a form filled in from the page, including the title, company, location, workplace type, salary, URL and description. Click **Match** if you want a score, check the fields, then click **Add to JobSync**. The panel gives you an **Open in JobSync** link to the new job.

The panel stays open while you move to the next posting, so you can go through several in a row. On the same site in the same tab, click **Reload job details** (↻) at the top of the panel to fill the form from the new posting; on another site or tab, click the toolbar icon again. If you select text on the page before the panel fills in, that selection becomes the description; to replace it later, select text and click **Use selection**. The moon icon at the top switches the panel to dark mode.

The extension talks only to your own JobSync address and reads a page only when you click its icon, **Reload job details** or **Use selection**. When you click **Match**, your JobSync sends the posting to the AI provider you set up there. Jobs it saves show "via Browser extension" in JobSync.

## How do I install the browser extension?

Install JobSync from the [Chrome Web Store](https://chromewebstore.google.com/detail/jobsync/ljdcjfppmgcgibojminkifofeeolhpmp) and click **Add to Chrome**. It works in Chrome and other Chromium browsers that can use Chrome Web Store extensions. After installing, pin the JobSync icon to the toolbar so it is one click away, then connect it to your JobSync with an access token. The extension needs JobSync 1.3.0 or later.

## How do I connect the browser extension to JobSync?

Generate an access token in JobSync, then paste your JobSync address and the token into the extension's options page. To get the token, open the avatar menu at the bottom of the sidebar, choose **Settings**, then **Access Tokens**, and click **Generate**. Name it "Browser extension" and copy it before you close the dialog — it is shown only once.

The options page opens by itself after you install the extension. Enter the address you open JobSync at, such as `http://192.168.x.x:3737`, without a path, and paste the token. Click **Test connection**. Chrome asks for permission to reach that address; allow it. A working connection shows your JobSync version, the token's name and its expiry date.

When the token is within 14 days of expiring, the side panel warns you. Generate a new token and paste it into the options page before then.

## How do I see how well a job fits my resume in the browser extension?

Click **Match** in the side panel, and JobSync scores the posting from 0 to 100 against your default resume. The panel shows the score, the resume it used and the AI model. Click the ↻ beside the score to score the posting again. Changing the title, company, location, workplace type or description clears the score.

Match uses the AI provider and model chosen in JobSync under **Settings → AI Provider**, and needs a default resume. The posting needs a title, a company and a description of at least 200 characters. If something is missing in JobSync, the panel says what and, where it can, links to the page that fixes it.

A score can take up to a minute while a local model loads; **Stop** cancels it. The score is not stored with the job when you save it. Each match counts toward the limit of 100 requests an hour that saves, API scripts and MCP share.

## What does the browser extension show about jobs I already have?

Under the match score, the side panel shows what JobSync already knows about the posting and its company:

- **Already saved** — the date you saved the posting, its status and an **Open** link to the job.
- **Blocked company** — your block reason, if the company is on your block list.
- **Other jobs at the company** — how many you have and how many you applied to, with links to up to five of them and their statuses.

The check runs by itself when the panel fills in and again when you change the title, company or URL. It changes nothing in JobSync, uses no AI and does not count toward the hourly limit. When JobSync has nothing on the posting or company, this part of the panel stays hidden.

## Why does saving a job say it is already saved?

JobSync found a job that matches the one you are saving, either with the same job URL or the same company and title. The panel shows "You already saved *Title* at *Company*" with two buttons: **Open** takes you to the existing job, and **Save anyway** adds this one as a separate job.

Use **Save anyway** when it really is a different job, such as the same title at the same company in another city.

## Why does saving a job say the company is blocked?

The company is on your block list, so JobSync won't save its jobs. The side panel shows your block reason, and **Match** and **Add to JobSync** are turned off. To save the job, unblock the company on the Companies page, then click the extension's toolbar icon on the posting again.

## What do I do when the connection test fails?

Read the message the test shows, because each one has a different fix:

- **Can't reach JobSync at that address.** Check that JobSync is running and that this computer can reach it. Check whether the address starts with `http://` or `https://`; an address typed without one is tried as `https://`. If JobSync uses a self-signed certificate, this computer must trust it first.
- **The token is invalid or has expired.** Generate a new token in JobSync and paste it in. A revoked token fails the same way.
- **This token can't add jobs.** The token lacks the `jobs:write` scope. Generate a new one.
- **Your JobSync is too old for the extension.** Your JobSync sent the test to its sign-in page, which means it predates the API. Update JobSync and test again.
- **That address doesn't look like JobSync.** Enter the address you open JobSync at, without a path such as `/dashboard`.
- **The extension needs permission to reach your JobSync address.** You declined Chrome's prompt. Test again and allow it.
