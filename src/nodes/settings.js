// Everything about you is in this node.
const settings = {
  // 1. Fill in these two
  allowedUsers: ['YOUR_TELEGRAM_USER_ID'],  // who can write to the bot. Leave it, send /start to your bot, and it tells you your number
  folderId: 'YOUR_GOOGLE_DRIVE_FOLDER_ID',  // the last part of the folder address, after /folders/

  // 2. How your notes look
  noteLanguage: 'English',                  // the summary is written in this language, whatever the source speaks
  timezone: 'UTC',                          // for the date in the note, for example 'Europe/Rome'
  categories: ['ai', 'code', 'business', 'marketing', 'design', 'science', 'health', 'other'], // the model picks one, and it becomes the first tag. Keep 'other'

  // 3. The model
  model: 'gemini-3.5-flash-lite',           // it has to accept video and the "URL context" tool
  titlesToLink: 300,                        // how many titles of your notes the model sees when it looks for links
};

return [{ json: settings }];
