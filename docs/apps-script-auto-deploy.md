# Automatic Apps Script updates

`.github/workflows/deploy-apps-script.yml` updates the Apps Script project and
publishes a new version of the SAME web app deployment (so `APPS_SCRIPT_URL`
never changes) whenever a change to `apps-script/*.gs` is merged to `main`.
It also runs `npm test` first, and stops if the tests fail.

It stays switched off until the script OWNER does this once.

## One-off setup (script owner)

1. **Turn on the Apps Script API**: open https://script.google.com/home/usersettings
   signed in as the owner, and switch "Google Apps Script API" on.
2. **Get a sign-in file** (needs Node.js on any computer):
   ```bash
   npm install -g @google/clasp@2.4.2
   ```
   ```bash
   clasp login
   ```
   Sign in with the owner account and allow access. This creates a file called
   `.clasprc.json` in your home folder (Mac: `~/.clasprc.json`,
   Windows: `C:\Users\<you>\.clasprc.json`). Open it and copy everything.
3. **In GitHub** (repo → Settings → Secrets and variables → Actions):
   - **Secrets** tab → New repository secret: name `CLASPRC_JSON`, value = the
     file contents.
   - **Variables** tab → New repository variable:
     - `APPS_SCRIPT_ID` = Apps Script editor → ⚙️ Project Settings → Script ID.
     - `APPS_SCRIPT_DEPLOYMENT_ID` = Apps Script editor → Deploy → Manage
       deployments → the current web app → Deployment ID.
4. **Test it**: repo → Actions → Deploy Apps Script → Run workflow. A green tick
   means the script is updated and redeployed.

## Still manual

- `authorizeTriggers`: Google only asks for new permissions in the editor, so if
  a change ever needs a new permission, the owner runs that once by hand.

## Security

`CLASPRC_JSON` lets this repo's workflows edit the owner's Apps Script projects.
Only give write access to the repo to people you trust with that. To revoke it,
remove the app "clasp" at https://myaccount.google.com/permissions and delete
the secret.
