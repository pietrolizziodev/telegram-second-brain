# Setup

You need: an n8n instance that Telegram can reach over HTTPS (n8n Cloud, or your own with a public address), a Telegram account, a Google account, a Gemini API key.

## 1. The bot

In Telegram, open **@BotFather**, send `/newbot` and follow the steps. Keep the token private: it is a password.

A bot can belong to one workflow only. If you already use one in n8n, make a new one, or the old workflow stops receiving messages.

## 2. The folder

1. In Google Drive, create a folder for the notes.
2. Open it and copy its id: the last part of the address, after `/folders/`.

## 3. The model

Create an API key in [Google AI Studio](https://aistudio.google.com/). The free tier is enough to start.

## 4. Import

In n8n, create an empty workflow, open the menu with the three dots, choose **Import from file** and pick `workflows/telegram-second-brain.json`.

From a terminal: `n8n import:workflow --input=workflows/telegram-second-brain.json`.

## 5. Credentials

Create them in n8n and select them in these nodes.

| Credential | Nodes |
|---|---|
| Telegram | Telegram, Say I am on it, Download the video, Tell me it is saved, Answer, Tell me it failed |
| Google Gemini ([guide](https://docs.n8n.io/integrations/builtin/credentials/googleai/)) | Send the video to Gemini, Ask Gemini |
| Google Drive OAuth2 ([guide](https://docs.n8n.io/integrations/builtin/credentials/google/)) | Notes in the folder, Save in Drive |

Check the Telegram nodes one by one. If you have more than one bot, n8n can pick the wrong one by itself.

On your own n8n, Google asks for an OAuth app: enable the **Google Drive API** in it, then publish it (Google Cloud → Google Auth Platform → Audience). While it is in testing, Google ends the login after seven days and the bot stops saving.

## 6. Settings

1. Publish the workflow.
2. Send `/start` to your bot. It answers with your Telegram id.
3. Open the **Settings** node. Put the id in `allowedUsers`, between quotes, and the folder id in `folderId`.
4. Look at the rest: the language of the notes, your time zone, the categories.
5. Publish again.

From now on the bot answers only to the people in `allowedUsers`. Everybody else gets silence.

## 7. First message

Send a link to an article. In less than a minute you should get the title, a summary and a link to the note.

## See the notes as a map

The folder is made of ordinary Markdown files, so any notes app can open it. To see it with [second-brain-3d](https://github.com/pietrolizziodev/second-brain-3d), download the folder from Drive, unzip it, and run:

```sh
npx github:pietrolizziodev/second-brain-3d "/path/to/the/folder"
```

With Google Drive for desktop you can skip the download and give it the path of the synced folder.

## Problems

| What you see | What to do |
|---|---|
| The bot never answers | Is the workflow published? Is your n8n reachable over HTTPS? Is your id in `allowedUsers`? |
| It answered before, now it does not | Another workflow with the same bot was published after this one |
| "The page did not open" | The site needs a login or blocks robots. Send the words you need as a note |
| "Only the beginning of this page was read" | See [How a page is read](how-it-works.md#how-a-page-is-read) |
| "Gemini refused the request (error 400)" | Wrong API key |
| "Gemini refused the request (error 404)" | The model name in Settings does not exist, or was retired |
| "the free quota is used up for now" | Wait, or enable billing in AI Studio |
| "A step of the workflow failed: Forbidden" or "not found" | Wrong folder id, or the Google login cannot see that folder |
| Google asks you to log in again every week | Publish your OAuth app, see step 5 |
