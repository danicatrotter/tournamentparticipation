// Builds apps-script/combined/Code.gs: every Apps Script source file in one file,
// so an update is one copy-paste into the Apps Script editor.
//   npm run bundle          write the file
//   buildBundle()           the text it should contain (used by the test)
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const SRC = path.join(root, "apps-script");
export const BUNDLE = path.join(SRC, "combined", "Code.gs");
// Code.gs first (doPost/doGet), then the files it calls
export const FILES = ["Code.gs", "Ladder.gs", "ExistingSheets.gs"];

export function buildBundle() {
  const extra = fs.readdirSync(SRC).filter((f) => f.endsWith(".gs") && !FILES.includes(f));
  if (extra.length) throw new Error("Add " + extra.join(", ") + " to FILES in scripts/bundle-apps-script.mjs");
  const parts = FILES.map((f) => {
    const text = fs.readFileSync(path.join(SRC, f), "utf8").replace(/\s+$/, "");
    return "// ════════ " + f + " ════════\n\n" + text + "\n";
  });
  const body = parts.join("\n");
  const id = crypto.createHash("sha256").update(body).digest("hex").slice(0, 8);
  return [
    "// Tournament Tracker - all Apps Script code in one file (build " + id + ")",
    "// GENERATED from apps-script/" + FILES.join(", ") + " by `npm run bundle`. Do not edit here.",
    "// The Apps Script project runs this automatically through apps-script/loader/Code.gs.",
    "// It also works pasted as-is: over Code.gs, as the only script file, then Deploy > New version.",
    "",
    body,
  ].join("\n");
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  fs.writeFileSync(BUNDLE, buildBundle());
  console.log("Wrote " + path.relative(root, BUNDLE));
}
