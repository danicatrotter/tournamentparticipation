// api/ladder.js
// GET /api/ladder?id=<spreadsheet id> - the "Recalculate ladder" link in each
// tracker points here. It always reaches the current Apps Script deployment
// (APPS_SCRIPT_URL), so the link keeps working after a redeploy.
var siteUrl = require("./_site.js");

function page(res, status, title, msg, ok) {
  var esc = function(s){ return String(s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;"); };
  res.statusCode = status;
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end('<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+
    '<title>'+esc(title)+'</title></head><body style="margin:0;background:#0d1b2a;color:#e8eef5;font-family:Georgia,serif">'+
    '<div style="max-width:560px;margin:60px auto;padding:28px;border-radius:12px;background:#132b45;border:1px solid '+(ok?'#3a7a4a':'#8a3a3a')+'">'+
    '<h1 style="font-size:1.3rem;margin:0 0 14px;color:#c8a84b">🏆 '+esc(title)+'</h1>'+
    '<p style="line-height:1.6;margin:0">'+esc(msg)+'</p>'+
    '<p style="margin:20px 0 0;font-size:0.85rem;color:#8fa8c8">You can close this tab and return to your spreadsheet.</p>'+
    '</div></body></html>');
}

module.exports = async function handler(req, res) {
  var id = String((req.query && req.query.id) || "");
  if (!/^[a-zA-Z0-9_-]{20,}$/.test(id)) return page(res, 400, "Ladder not updated", "This link is missing the tracker's ID.", false);
  var appsScriptUrl = process.env.APPS_SCRIPT_URL;
  if (!appsScriptUrl) return page(res, 500, "Ladder not updated", "APPS_SCRIPT_URL environment variable not set.", false);
  try {
    var response = await fetch(appsScriptUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action:"recalculate", sheetUrl:id, siteUrl:siteUrl(req) }),
      redirect: "follow",
    });
    var text = await response.text(), data;
    try { data = JSON.parse(text); } catch(e) { throw new Error("The Apps Script returned an unexpected response. Check it is deployed as a web app."); }
    if (!data.ok) throw new Error(data.error || "Apps Script error");
    return page(res, 200, "Ladder updated", data.autoUpdate
      ? "✅ The ladder has been recalculated. Auto-update is on, so it will now update by itself as results are entered."
      : "✅ The ladder has been recalculated. ⚠️ Auto-update is still off: " + data.autoError, true);
  } catch(err) {
    return page(res, 500, "Ladder not updated", "❌ " + err.message, false);
  }
};
