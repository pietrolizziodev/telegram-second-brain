# telegram-second-brain

An n8n workflow behind a Telegram bot. You send it a video, the link of a web page or a few words. It reads them, summarizes them, and saves a Markdown note in your Google Drive folder, linked to the notes you already have.

![The workflow in the n8n editor](media/workflow.png)

This is a note it wrote, from [an article on prompt injection](https://simonwillison.net/2022/Sep/12/prompt-injection/):

```markdown
---
title: "Prompt injection attacks against GPT-3"
created: 2026-12-30 10:00
type: page
source: "https://simonwillison.net/2022/Sep/12/prompt-injection/"
tags: [ai, prompt-injection, gpt-3, security]
---

This article discusses prompt injection, a security vulnerability where malicious
inputs trick large language models like GPT-3 into ignoring prior instructions. [...]

## Key points
- The vulnerability arises when applications assemble prompts by concatenating
  strings with untrusted user input.
- Using JSON quoting workarounds or additional AI detection layers can still be
  bypassed by clever adversarial inputs.
  [...]
```

And these are 25 notes from the same test, opened with [second-brain-3d](https://github.com/pietrolizziodev/second-brain-3d). Obsidian and any other app that reads Markdown work too.

![A note in the 3D map, with the notes it links to](media/map-note.jpg)

## The problem

I save a lot of videos and links, and I do not remember what is in all of them. A list of addresses does not help: to know what is inside, you have to open everything a second time.

So the bot reads the thing when you send it. What you keep is the content, with the link next to it.

## It says when it could not read

If a page does not open, a model can still write a good summary, because it already knows the subject. In a test the text of *War and Peace* did not open, and Gemini told me about the book anyway.

So the model does not decide if a page was read. The code does, from the status that Gemini returns for each address:

| What happens | What you get |
|---|---|
| The page does not open: login, blocked robots, 404 | "Not saved", with the reason |
| It opens but shows only "enable JavaScript" | "Not saved", with the reason |
| The page is long and only the beginning arrives | The note says where the reading stopped |
| Gemini is busy or out of quota | Up to five tries, then it tells you |
| Any of these, but you wrote something next to the link | Your words are saved, without a summary |

## How it works

```mermaid
flowchart LR
  T[Telegram] --> W{Are you<br/>allowed?}
  W -- no --> X[Silence]
  W -- yes --> K{What is it?}
  K -- video --> D[Download it<br/>and give it to Gemini]
  K -- page, YouTube, text --> N[Titles of<br/>your notes]
  D --> N
  N --> G[Gemini<br/>summary, tags, related notes]
  G --> C[Checks in code<br/>was it read? do the links exist?]
  C --> S[(Markdown file<br/>in Google Drive)]
  C --> R[Answer<br/>on Telegram]
  S --> R
```

| File | What it is |
|---|---|
| `workflows/telegram-second-brain.json` | The workflow. Import this |
| `src/nodes/*.js`, `src/prompt.md` | The code of each node and the prompt, one file each. `npm run build` puts them in the JSON file |
| [docs/setup.md](docs/setup.md) | Every step, from the bot to the first note |
| [docs/how-it-works.md](docs/how-it-works.md) | How a page is read, how notes are linked, what I do with text from strangers |

## Set up

1. Create a Telegram bot, a Google Drive folder and a Gemini API key.
2. Import the workflow in n8n and select your credentials.
3. Publish it and send `/start` to the bot: it answers with your Telegram id.
4. Open the **Settings** node, put in that id and the id of the folder, and publish again.
5. Send a link.

Telegram has to reach your n8n over HTTPS. Every step in detail: [docs/setup.md](docs/setup.md).

## What it costs

| Part | Cost |
|---|---|
| Telegram bot, Google Drive | Free |
| n8n | Self-hosted: free, you pay for your server. Cloud: a paid plan |
| Gemini | Free tier: 0. Paid tier: about 0.003 USD per web page |

How I got the last number. In the test below, a page that was read used on average 7,780 tokens, 380 of them for the answer. The list price of Gemini 3.5 Flash-Lite, read on 30 December 2026, is 0.30 USD per million tokens in and 2.50 out. Videos use more: a YouTube clip took about 14,000 tokens.

On the free tier Google can use what you send to improve its products. That includes your own words and the titles of your notes.

## What to expect

One round on real pages with the real Gemini, 30 December 2026: 28 web pages, a YouTube video and a short text, each sent once with the prompt of this repository. Telegram and Drive were not part of this check, they have their own round below.

One round on my own n8n 2.50.7, 31 December 2026, with a real Telegram bot and a real Drive folder: a web page, a short text, a video, a page behind a login and an internal address. The first three became notes, and the text note was linked to the page note. The login page was reported as not read and the internal address was refused, with nothing saved for either. Each run ended about 5 s after the message for the page and the text, and 11 s for the video. That is one try each.

| | |
|---|---|
| Pages read | 23 of 28 |
| Not read, and it said so | 5: a web app, X, the Financial Times, a book on Project Gutenberg, a Google developer page |
| Read only in part, and it said so | 3 of the 23: RFC 9110, a Python reference page, the Telegram Bot API |
| Time for the answer of Gemini | Half of them within about 5 seconds, the slowest 31 |

The two slow parts of that time are Gemini being busy and the pause before trying again. In a shorter test without the second try, 5 requests out of 18 failed for that reason.

## Safety

- Only the ids in `allowedUsers` get an answer. Everybody else gets silence.
- Your server never opens the addresses you send: Gemini does. IP addresses, `localhost` and internal names are refused.
- Web pages are written by strangers, so they are treated as data. The model can open the page and answer, nothing else.
- In text that is not yours, HTML, images, `[[links]]`, tags and code blocks are made harmless before they reach the note.
- It creates files and never changes or deletes one.
- The Google Drive login that n8n asks for covers your whole Drive, not one folder. The workflow uses only the folder in Settings.
- The JSON file contains no credentials. A test looks for keys, tokens, emails, ids and IP addresses in every file.

## Limits

- Long pages are read only at the beginning, roughly the first 6,000 to 14,000 tokens in my tests.
- Pages behind a login or a paywall cannot be read, and neither can most web apps.
- Videos on Telegram: 20 MB at most, a limit of Telegram. YouTube videos have to be public. Google calls that feature a preview, so it can change.
- The summary is written by a model. Open the source before you rely on a number.
- The same link sent twice makes two notes.
- Photos, voice messages and PDF files sent to the bot are not read. A link to a public PDF is.

## Tests

```bash
npm test          # 36 checks, no dependencies: JSON, connections, code of every node, addresses, notes, secrets
npm run test:n8n  # optional: starts a real n8n, publishes the workflow and sends it messages, with fake services on your computer
```

The second one needs n8n (`N8N_BIN=/path/to/n8n`) and `openssl`. Last run: n8n 2.50.22 on Node 24, 30 December 2026, 11 of 11. I have not tried it on n8n 3.

It found two things that the first one could not see. Inside an n8n Code node the `URL` class does not exist, so every link was "not valid". And when a workflow is imported from the terminal, n8n builds the address of the Telegram trigger from the name of the node: with a space in the name, Telegram gets a 404. That is why the trigger is called just "Telegram".

## Choices

- **Markdown files, not a database or a sheet.** You can read them in ten years with any program.
- **One folder.** The category is a tag, so there is nothing to sort by hand.
- **Links only to notes that exist.** The model proposes, the code checks the names.
- **Your words stay yours.** The model adds a title and tags to them, it does not rewrite them.

## Built with Claude Code

The workflow, its code, the tests and these pages were made with Claude Code.

## Author

Pietro Lizzio, software developer: [LinkedIn](https://www.linkedin.com/in/pietrolizziodev). Questions or problems: open an issue in this repository.

## License

[MIT](LICENSE). The names of the services belong to their owners. This project is not affiliated with any of them.
