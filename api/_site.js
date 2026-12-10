// The web form's own address, for links written into the sheets.
// SITE_URL (optional) overrides; otherwise Vercel's production domain.
module.exports = function siteUrl(req) {
  var raw = process.env.SITE_URL
    || (process.env.VERCEL_PROJECT_PRODUCTION_URL && "https://" + process.env.VERCEL_PROJECT_PRODUCTION_URL)
    || (req.headers && req.headers.host && "https://" + req.headers.host)
    || "";
  raw = String(raw).replace(/\/+$/, "");
  return /^https:\/\/[a-z0-9.-]+$/i.test(raw) ? raw : "";
};
