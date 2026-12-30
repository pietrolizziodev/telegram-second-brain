# How it works

## What happens to a message

| You send | What it does |
|---|---|
| A link, alone or with up to 300 characters of your own | Reads the page. Your words are kept next to the summary |
| A YouTube link | Reads the video from its address |
| A video, 20 MB at most | Downloads it from Telegram, hands it to Gemini, keeps the transcript if the talk is short |
| Text, or a long text with a link in it | Keeps the text exactly as it is and adds a title, tags and links |
| Something else (photo, voice message, PDF) | Tells you what it can read |

Only the first link of a message is read. 20 MB is the limit Telegram sets for bots.

## How a page is read

Gemini opens the page itself, with its [URL context](https://ai.google.dev/gemini-api/docs/url-context) tool. I chose this instead of downloading the page from n8n for one reason: a server that opens any address it is given can be sent to look inside its own network. Here the server never opens the address. It also refuses the ones that are not public web pages: IP addresses, `localhost`, names such as `.local` or `.internal`, ports, addresses with a user name.

The answer of the model is not enough to know if a page was read. In a test, the text of *War and Peace* did not open, and Gemini told me about the book anyway, because it knows it. So the code looks at the status Gemini returns for each address it tried, and saves the summary only if all of them were opened. "All" matters: when a page fails, the model sometimes tries the home page of the site instead.

Then there is the case where the page opens but shows only "enable JavaScript". The status is fine, so here the model is asked whether there was something to read.

**Long pages are cut.** Gemini gets the beginning of a long page, and says nothing about it unless you ask. I asked it for the last words it had received, on five long pages: all five stopped before the end, after 6,000 to 14,000 tokens. RFC 9110 stops in section 4 of 19. So the request has a field for this, and the note tells you where the reading stopped:

> Only the beginning of this page was read, up to "4.1. URI References".

It is the model that answers that question, so take it as a good hint and not as a guarantee.

## The note

```markdown
---
title: "Prompt injection attacks against GPT-3"
created: 2026-12-30 10:42
type: page
source: "https://simonwillison.net/2022/Sep/12/prompt-injection/"
tags: [ai, prompt-injection, security]
---
```

After that: the summary, key points, tools and links, things to check before you use them, your own words, the transcript, and related notes. Empty sections are left out. The headings are in English; to change them, edit `src/nodes/write-note.js`.

## Links between notes

The names of the files in the folder go to the model, up to 300 of them, and it picks the ones about the same subject. The code keeps only names that exist, so there are no links to notes that nobody wrote. A new note links to older ones, never the other way round: old files are not touched.

Two things with the same title become `Title` and `Title 2`. Nothing is overwritten.

## Text from strangers

A web page can contain anything, including orders for an AI. What limits the damage:

- the model can only open the page and answer. It cannot send, delete or read your other notes, it sees only their titles;
- its answer has a fixed shape, and the code builds the note;
- in text that is not yours, HTML, images, `[[links]]`, `#tags` and code blocks are made harmless, because a notes app could run or load them;
- your own words are kept as you wrote them. A message you forward counts as somebody else's.

The model can still be fooled about the content: a page can lie, and the summary will repeat it.

## Change it

The JSON file is built from `src/`. Edit the files there, then:

```bash
npm run build
npm test
```

You can also edit the nodes directly in n8n. Everything about you is in **Settings**.
