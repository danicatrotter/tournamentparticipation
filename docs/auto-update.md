# Apps Script auto-update

The Apps Script project updates itself from GitHub (`apps-script/Updater.gs`).
Every hour, and whenever the site POSTs `{action:"updateNow"}`, it checks the
latest commit on `main`. If it is new, it:

1. copies every `apps-script/*.gs` file into the project (test files are not copied;
   files that only exist in the project are kept),
2. saves a new version ("GitHub abc1234"),
3. points the live web app deployment at that version. The `/exec` address does not change.

The manifest (`appsscript.json`: permissions and web app settings) is never
changed automatically. If a change needs new permissions, the update stops
with a message, and the manifest is pasted by hand once.

## One-time setup

1. Turn on **Google Apps Script API**: https://script.google.com/home/usersettings
2. In the Apps Script editor:
   - **+ → Script**, name it `Updater`, paste `apps-script/Updater.gs`, save.
   - **Project Settings** (gear) → tick **Show "appsscript.json" manifest file in editor**.
     Open `appsscript.json` and replace its contents with `apps-script/appsscript.json`. Save.
3. Choose **setupAutoUpdate** in the function list → **Run** → **Review permissions** → **Allow**.
   The execution log should show `"updated":true`. Code.gs, Ladder.gs and
   ExistingSheets.gs are now the GitHub versions and the web app is redeployed.

## Limits

- Apps Script keeps at most 200 versions per project. One is used per merged change.
- A broken file on `main` is installed like any other, so run `npm test` before merging.
