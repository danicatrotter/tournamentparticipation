# Updating the Apps Script code

The Apps Script project holds one small file, the loader
(`apps-script/loader/Code.gs`). It downloads the tracker code from GitHub main
(`apps-script/combined/Code.gs`) and runs it, so merged changes go live by
themselves within about 5 minutes. No pasting, no new versions.

- `apps-script/combined/Code.gs` is built from `apps-script/Code.gs`, `Ladder.gs`
  and `ExistingSheets.gs` by `npm run bundle`; `npm test` fails if it is stale.
- The loader keeps a copy in Script Properties (keys `loaderCode_*`), so the
  tracker keeps working if GitHub is down, and it never switches to new code
  that fails to load.
- Check what is running: open the web app address (`.../exec`) in a browser.
  It shows the `build` id, which matches the first line of the combined file.
- Go live now instead of within 5 minutes: run **updateNow** in the editor, or
  POST `{"action":"updateNow"}` to the web app.
- Anyone who can push to main changes the live code, which runs as the owner.

## One-time setup

1. Copy https://raw.githubusercontent.com/danicatrotter/tournamentparticipation/main/apps-script/loader/Code.gs
2. In the Apps Script editor, open **Code.gs**, select all, paste, **Save**.
3. Delete every other script file (Ladder.gs, ExistingSheets.gs, Updater.gs):
   ⋮ next to each → **Delete**.
4. Choose **updateNow** in the function list → **Run**. The log shows the build.
5. **Deploy → Manage deployments →** pencil **→ Version: New version → Deploy.**
   The web app address stays the same.

The loader itself only needs pasting again if `apps-script/loader/Code.gs`
changes (rare). `appsscript.json` only needs pasting when it changes.

## Fallback

`apps-script/combined/Code.gs` also works pasted on its own over Code.gs (then
New version), if the loader ever cannot be used.
