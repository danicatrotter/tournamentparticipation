# Updating the Apps Script code

All the Apps Script code is published as one file: `apps-script/combined/Code.gs`.
It is built from `apps-script/Code.gs`, `Ladder.gs` and `ExistingSheets.gs` by
`npm run bundle`, and `npm test` fails if it is out of date.

Copy it from: https://raw.githubusercontent.com/danicatrotter/tournamentparticipation/main/apps-script/combined/Code.gs

## Each update (about a minute)

1. Open the link above, select all (Ctrl+A / Cmd+A) and copy.
2. In the Apps Script editor, open **Code.gs**, select all, paste, **Save**.
3. **Deploy → Manage deployments →** pencil on the live deployment **→ Version: New version → Deploy**.
   The web app address stays the same.

The first line of the file shows a build id (for example `build da26a191`), so
you can tell which version is pasted.

## First time only

- Delete the other script files (Ladder.gs, ExistingSheets.gs, Updater.gs):
  click the ⋮ next to each file **→ Delete**. Keeping them would define every
  function twice.
- `appsscript.json` only needs pasting when it changes on GitHub
  (Project Settings → Show "appsscript.json" in editor).
- The old self-updater's hourly trigger removes itself the next time it runs.
