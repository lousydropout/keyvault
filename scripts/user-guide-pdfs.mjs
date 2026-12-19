// Render the reviewed Markdown as offline, linked, topic-by-topic A4 guides.
// Requires Pandoc, Lato and the Playwright Chromium build used by the browser tests.
import { chromium } from "playwright-core";
import { execFileSync } from "node:child_process";
import { mkdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join, normalize } from "node:path";

const root = fileURLToPath(new URL("../", import.meta.url));
const out = join(root, "output/pdf");
const blob = "https://github.com/lousydropout/keyvault/blob/main/";
const data = async path => "data:image/png;base64," + (await readFile(join(root, path))).toString("base64");

const topics = [
  "set-up-your-vault", "protect-this-browser", "connect-a-private-repository",
  "use-s3", "add-backups-without-changing-primary-storage", "verify-backups-in-the-extension",
  "read-the-verification-report", "switch-reconnect-or-restore", "save-and-fill-logins",
  "map-additional-sign-in-fields", "fill-or-edit-a-login", "check-the-destination-before-filling",
  "add-an-authenticator", "move-from-google-authenticator-or-authy", "move-a-code-out-of-keyvault",
  "use-a-passkey", "use-a-passkey-with-the-panel-closed", "secure-notes-and-site-icons",
  "back-up-your-passwords", "import-records", "import-passwords-from-chrome-or-brave",
  "review-import-groups", "sync-between-browsers", "check-the-latest-copy", "save-a-github-checkpoint",
  "move-sync-connections-to-another-device", "lock-or-log-out", "clear-this-browser",
  "restore-access", "restore-from-a-private-repository", "publish-to-a-blockchain",
  "configure-a-manual-github-backup", "publish-pending-edits", "edit-a-wallet-login-on-two-devices",
];

const style = `
@page { size:A4; margin:0 }
* { box-sizing:border-box }
body { margin:0; font-family:Lato,sans-serif; color:#2b2f48; --accent:#5035aa; --pale:#f1eefe }
body.mobile { --accent:#086953; --pale:#e1f6ef }
section { position:relative; width:210mm; height:296.8mm; break-after:page; padding:0 16mm }
header { margin:0 -16mm 9mm; padding:0 16mm; height:20mm; display:flex; align-items:center;
  background:#16162e; color:#e4e0ff; font-size:12pt; gap:17px; font-weight:700 }
header img { width:29px; height:29px; margin-right:-10px }
header b { color:#fff; font-size:17pt; font-weight:900; letter-spacing:-.5px }
header small { margin-left:auto; letter-spacing:1.3px; font-size:9.3pt; color:#a3eedc }
footer { position:absolute; bottom:8mm; left:16mm; right:16mm; display:flex; justify-content:space-between;
  font-size:10pt; border-top:1px solid #d7dbef; padding-top:10px; color:#5c617f }
footer a { text-decoration:none; font-weight:700 }
article { display:flow-root; font-size:12pt; line-height:1.43; overflow-wrap:anywhere }
h1,h2,h3,h4 { color:#1b1935; font-weight:900; letter-spacing:-.02em; line-height:1.14; margin:1em 0 .48em }
h1 { font-size:26pt; margin:0 0 .68em }
article h2,article h3,article h4 { color:var(--accent); font-size:1.27em }
p,table,blockquote,ol,ul { margin:0 0 .86em }
strong { color:#191937; font-weight:800 }
a,code,li::marker { color:var(--accent) }
code { font-size:.9em; font-family:"DejaVu Sans Mono",monospace }
ol,ul { padding-left:1.38em }
li { padding-left:.32em; margin-bottom:.65em }
li::marker { font-weight:900 }
blockquote { background:var(--pale); border-left:4px solid var(--accent); padding:.82em 1em }
blockquote p:last-child { margin-bottom:0 }
figure { float:right; margin:0 0 1em 1.45em; width:39% }
figure img { display:block; width:100%; height:auto; border-radius:8px }
table { border-collapse:collapse; font-size:.94em; width:100%; clear:both }
th,td { padding:.5em .7em; text-align:left; vertical-align:top; border-bottom:1px solid #d7dbef }
thead,tbody tr:nth-child(even) { background:var(--pale) }
th { color:var(--accent) }
td:first-child { width:30%; font-weight:700 }
nav a { display:flex; justify-content:space-between; gap:1em; text-decoration:none; font-weight:700;
  padding:.42em 0; border-bottom:1px solid #dcd9ec }
nav span { color:#65698a }
`;

const browser = await chromium.launch({ channel: "chromium" });
try {
  await mkdir(out, { recursive:true });
  for (const mobile of [false, true]) {
    const logo = await data(mobile ? "mobile/android/app/src/main/res/mipmap-xxxhdpi/ic_launcher.png" :
      "browser-extension/public/icons/icon192.png");
    const source = mobile ? "mobile/docs/user-guide.md" : "docs/guide/keyvault-user-guide.md";
    const html = execFileSync("pandoc", ["-f", "gfm", "-t", "html5", "--wrap=none", join(root, source)], { encoding:"utf8" });
    const images = {};
    for (const [, path] of html.matchAll(/<img src="([^"]+)"/g)) images[path] = await data(join(dirname(source), path));
    const linked = html.replace(/href="(?!https?:|#)([^"]*)"/g, (_, path) =>
      'href="' + blob + normalize(join(dirname(source), path)) + '"');
    const name = mobile ? "Mobile user guide" : "Browser user guide";
    const page = await browser.newPage({ offline:true });
    await page.setContent(`<!doctype html><html><head><meta charset="utf-8"><title>Keyvault | ${name}</title>
      <style>${style}</style></head><body class="${mobile ? "mobile" : ""}"><main>${linked}</main></body></html>`);
    const summary = await page.evaluate(async ({ images, topics, mobile, logo, name }) => {
      const source = document.querySelector("main");
      const sections = [];
      const headings = Array.from(source.querySelectorAll("h2"));
      const title = source.querySelector("h1");
      const nav = document.createElement("nav");
      // Keep direct navigation in the mobile footer and a numbered index in the browser guide.
      let links = `<a href="#${title.id}">Contents</a><span>December 2026</span>`;
      if (mobile) {
        const labels = ["Start", "Logins", "Android", "Browsers", "Backup", "Transfers", "Help"];
        if (headings.length !== labels.length) throw Error("Update mobile navigation");
        links = headings.map((h, i) => `<a href="#${h.id}">${labels[i]}</a>`).join("");
        source.querySelector("#in-this-guide").nextElementSibling.remove();
        source.querySelector("#in-this-guide").remove();
        title.remove();
        source.prepend(headings[0]);
      } else {
        const info = title.nextElementSibling;
        const [, notes, privacy] = info.querySelectorAll("a");
        info.replaceChildren(notes, "   ·   ", privacy);
        source.querySelector("blockquote").nextElementSibling.replaceWith(nav);
        topics.unshift(headings[0].id);
        for (const id of topics) if (!document.getElementById(id)) throw Error("Missing topic: " + id);
      }
      const pages = new Set(mobile ? headings.map(el => el.id) : topics);
      let article;
      for (const node of Array.from(source.children)) {
        if (!article || pages.has(node.id)) {
          const section = document.createElement("section");
          section.innerHTML = `<header><img alt="" src="${logo}"><b>Keyvault</b>${name}
            <small>${mobile ? "PREVIEW  /  0.1.0" : "CHROME &amp; BRAVE  /  0.7.0 PREVIEW"}</small></header>
            <article></article><footer>${links}<b></b></footer>`;
          document.body.append(section);
          sections.push(section);
          article = section.querySelector("article");
          const h = document.createElement("h1");
          h.id = node.id; h.textContent = node.textContent;
          article.append(h);
        } else if (node.matches("img") || node.querySelector("img")) {
          const image = node.matches("img") ? node : node.querySelector("img");
          image.src = images[image.getAttribute("src")];
          const figure = document.createElement("figure");
          figure.append(image);
          article.querySelector("h1").after(figure);
        } else article.append(node);
      }
      source.remove();
      const index = mobile ? null : nav;
      if (index) for (const heading of headings) {
        const link = document.createElement("a");
        link.href = "#" + heading.id;
        link.textContent = heading.textContent;
        const number = document.createElement("span");
        number.textContent = String(sections.indexOf(document.getElementById(heading.id).closest("section")) + 1).padStart(2,"0");
        link.append(number);
        index.append(link);
      }
      await Promise.all(Array.from(document.images, image => image.decode()));
      await document.fonts.ready;
      const summary = [];
      for (const [i, section] of sections.entries()) {
        const article = section.querySelector("article");
        const footer = section.querySelector("footer");
        footer.querySelector("b").textContent = (i + 1) + "  /  " + sections.length;
        const bottom = footer.getBoundingClientRect().top - 16;
        const fig = article.querySelector("figure");
        for (let size = 12.5; size >= 8; size -= .1) {
          article.style.fontSize = size + "pt";
          if (fig) fig.style.width = Math.max(30, Math.min(40, 31 + (size-10)*4)) + "%";
          if (article.getBoundingClientRect().bottom <= bottom) break;
        }
        const size = parseFloat(article.style.fontSize);
        const space = Math.round(bottom - article.getBoundingClientRect().bottom);
        summary.push([i+1,article.querySelector("h1").textContent,size,space]);
        if (size < 9.5 || space < 0 || article.scrollWidth > article.clientWidth + 1) {
          throw Error("Revise page layout: " + summary.at(-1));
        }
      }
      for (const a of document.querySelectorAll("a[href^='#']"))
        if (!document.getElementById(a.hash.slice(1))) throw Error("Unresolved " + a.hash);
      return summary;
    }, { images, topics, mobile, logo, name });
    console.table(summary);
    await page.pdf({ path:join(out, mobile ? "keyvault-mobile-user-guide.pdf" : "keyvault-user-guide.pdf"),
      preferCSSPageSize:true, printBackground:true, tagged:true, outline:true });
    await page.close();
  }
} finally {
  await browser.close();
}
