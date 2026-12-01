// Build the GitHub Pages site: an unlock page + payload.bin (the whole offline app,
// encrypted with AES-256-GCM, key = PBKDF2-SHA256(passphrase, salt, 600k)).
// Only ciphertext is published; the passphrase is never written anywhere.
//
//   python tools/build_single.py                 (first: builds dist/C130-TOLD.html)
//   node tools/build_pages.mjs [--out docs] [--new-salt]
//
// The passphrase is read from the TOLD_PASSPHRASE environment variable, or asked for
// (hidden) in the terminal. The salt of an existing <out>/payload.bin is reused so phones
// that already unlocked keep working after an update; --new-salt forces everyone to
// re-enter the passphrase (use it when you change the passphrase).
import { webcrypto as crypto } from "node:crypto";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const outDir = path.resolve(ROOT, args.includes("--out") ? args[args.indexOf("--out") + 1] : "docs");
const newSalt = args.includes("--new-salt");

function askHidden(prompt) {
  return new Promise((resolve, reject) => {
    const stdin = process.stdin;
    if (!stdin.isTTY) return reject(new Error("no terminal: set TOLD_PASSPHRASE"));
    process.stdout.write(prompt);
    stdin.setRawMode(true); stdin.resume(); stdin.setEncoding("utf8");
    let s = "";
    const onData = (ch) => {
      if (ch === "\r" || ch === "\n") { stdin.setRawMode(false); stdin.pause(); stdin.off("data", onData); process.stdout.write("\n"); resolve(s); }
      else if (ch === "\u0003") { process.exit(130); }
      else if (ch === "\u007f" || ch === "\b") { s = s.slice(0, -1); }
      else s += ch;
    };
    stdin.on("data", onData);
  });
}

async function main() {
  const appFile = path.join(ROOT, "dist", "C130-TOLD.html");
  if (!fs.existsSync(appFile)) throw new Error("dist/C130-TOLD.html missing: run python tools/build_single.py first");
  const dataFile = path.join(ROOT, "data", "workbook.js");
  if (fs.existsSync(dataFile) && fs.statSync(dataFile).mtimeMs > fs.statSync(appFile).mtimeMs)
    throw new Error("data/workbook.js is newer than dist/C130-TOLD.html: run python tools/build_single.py first");

  let pass = process.env.TOLD_PASSPHRASE;
  if (!pass) {
    pass = await askHidden("Passphrase: ");
    const again = await askHidden("Repeat passphrase: ");
    if (pass !== again) throw new Error("passphrases do not match");
  }
  pass = pass.trim();
  if (pass.length < 12) {
    if (!args.includes("--allow-short")) throw new Error("use a passphrase of at least 12 characters (several words is best), or pass --allow-short to accept a weaker one");
    console.warn("WARNING: short passphrase. payload.bin is public and can be attacked offline; a longer passphrase is much safer.");
  }

  fs.mkdirSync(outDir, { recursive: true });
  const old = path.join(outDir, "payload.bin");
  const kept = !newSalt && fs.existsSync(old);
  const salt = kept ? new Uint8Array(fs.readFileSync(old).subarray(0, 16)) : crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));

  // Stored uncompressed: decompressing in the browser needs DecompressionStream, which
  // older iPads/iPhones (before iOS 16.4) lack. Ciphertext would not compress anyway.
  const html = fs.readFileSync(appFile);
  const gz = html;
  const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(pass), "PBKDF2", false, ["deriveKey"]);
  const key = await crypto.subtle.deriveKey({ name: "PBKDF2", salt, iterations: 600000, hash: "SHA-256" }, base, { name: "AES-GCM", length: 256 }, false, ["encrypt"]);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, gz));
  const payload = Buffer.concat([salt, iv, ct]);
  fs.writeFileSync(old, payload);

  const version = createHash("sha256").update(payload).digest("hex").slice(0, 12);
  const pages = path.join(ROOT, "pages");
  fs.copyFileSync(path.join(pages, "unlock.html"), path.join(outDir, "index.html"));
  fs.copyFileSync(path.join(pages, "manifest.webmanifest"), path.join(outDir, "manifest.webmanifest"));
  for (const f of ["icon-180.png", "icon-192.png", "icon-512.png", "icon-maskable-512.png"]) fs.copyFileSync(path.join(pages, f), path.join(outDir, f));
  fs.writeFileSync(path.join(outDir, "sw.js"), fs.readFileSync(path.join(pages, "sw.js"), "utf8").replace("__VERSION__", version));
  fs.writeFileSync(path.join(outDir, ".nojekyll"), "");

  // safety: nothing but ciphertext may carry the app
  for (const f of fs.readdirSync(outDir)) {
    if (f === "payload.bin" || f.endsWith(".png")) continue;
    const t = fs.readFileSync(path.join(outDir, f), "utf8");
    if (t.includes("TOLD_DATA") || t.includes("'DB 3-")) throw new Error("plain chart data found in " + f);
  }
  console.log(`site written to ${outDir}`);
  console.log(`payload.bin ${(payload.length / 1e6).toFixed(2)} MB (app ${(html.length / 1e6).toFixed(1)} MB), version ${version}, salt ${kept ? "kept (unlocked phones keep working)" : "new (everyone enters the passphrase again)"}`);
}

main().catch((e) => { console.error("ERROR:", e.message); process.exit(1); });
