// Turn a non-JSON reply from the Apps Script web app into a plain-English error.
module.exports = function explainAppsScriptReply(text, status) {
  var t = String(text || "");
  var title = (t.match(/<title>([^<]*)<\/title>/i) || [])[1] || "";
  if (/accounts\.google\.com|ServiceLogin|Sign in - Google/i.test(t) || /sign in/i.test(title)) {
    return "The Apps Script asked for a Google sign-in. In the Apps Script editor go to Deploy → Manage deployments → edit, " +
      "set Who has access to Anyone and Execute as to Me, then deploy a New version.";
  }
  if (/Script function not found/i.test(t)) {
    return "The Apps Script is missing its doPost function - Code.gs is missing or incomplete. Paste Code.gs again, save, then deploy a New version.";
  }
  if (status === 404 || /not found|could not be found|unable to open the file/i.test(title + t.slice(0, 3000))) {
    return "The Apps Script web app address was not found. It may have been deleted or replaced by a new deployment. " +
      "Check APPS_SCRIPT_URL in Vercel matches Deploy → Manage deployments → Web app URL.";
  }
  if (/^\s*</.test(t)) {
    return "The Apps Script crashed before it could answer. Usually a .gs file was not pasted completely. " +
      "Open each file in the Apps Script editor and click Save - a red error shows the broken file and line. " +
      "Fix it, then deploy a New version." + (title ? " (Google said: " + title.trim() + ")" : "");
  }
  return "The Apps Script returned an unexpected response: " + t.slice(0, 200);
};
