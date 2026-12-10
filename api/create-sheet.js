// api/create-sheet.js
// Forwards the request to the Google Apps Script Web App.
// body.action selects the operation: (none) create, listTeams, addPlayers, addLadder
// Set APPS_SCRIPT_URL in Vercel environment variables
var siteUrl = require("./_site.js");
var explain = require("./_explain.js");

module.exports = async function handler(req, res) {
  res.setHeader("Content-Type", "application/json");

  if (req.method !== "POST") {
    return res.status(405).json({ error:"Method not allowed" });
  }

  var appsScriptUrl = process.env.APPS_SCRIPT_URL;
  if (!appsScriptUrl) {
    return res.status(500).json({ error:"APPS_SCRIPT_URL environment variable not set" });
  }

  try {
    var response = await fetch(appsScriptUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      // siteUrl: this site's address, used for the Ladder's "Recalculate" link
      body: JSON.stringify(Object.assign({}, req.body, { siteUrl: siteUrl(req) })),
      redirect: "follow",
    });

    var text = await response.text();
    var data;
    try {
      data = JSON.parse(text);
    } catch(e) {
      return res.status(500).json({ error: explain(text, response.status) });
    }

    if (!data.ok) {
      return res.status(500).json({ error: data.error || "Apps Script error" });
    }

    // Pass everything back (url for new trackers, teams for listTeams, etc.)
    delete data.ok;
    return res.status(200).json(data);

  } catch(err) {
    return res.status(500).json({ error: err.message });
  }
};
