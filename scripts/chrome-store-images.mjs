// Compose Store artwork from the reviewed synthetic panel captures. No browser profile or network.
import { chromium } from "playwright-core";
import { readFile, mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

const root = fileURLToPath(new URL("../", import.meta.url));
const output = join(root, "docs/releases/chrome-store-0.7.0");
const png = async path => "data:image/png;base64," + (await readFile(join(root, path))).toString("base64");
const mark = await png("browser-extension/public/icons/icon192.png");
const shots = [
  ["01-vault", "vault", "Choose the", "right login.", "Start with accounts for this site. Check the address, then choose Fill."],
  ["02-storage", "storage", "Choose where", "to sync.", "Use your private GitHub repository, an S3 bucket or a supported blockchain."],
  ["03-backup", "backups", "Keep an", "extra copy.", "Add separate S3 backups. Check each copy’s status and retry a missed update."],
  ["04-passkey", "passkey-automatic", "Review each", "passkey request.", "Check the site and account before you approve. You can use the browser’s provider instead."],
  ["05-protect", "protect", "Set your", "unlock interval.", "Protect this browser with a passphrase. Save the recovery code outside this profile."],
];

const browser = await chromium.launch({ channel: "chromium" });
try {
  const page = await browser.newPage({ offline: true });
  await mkdir(output, { recursive: true });
  async function render(name, width, height, html) {
    await page.setViewportSize({ width, height });
    await page.setContent(`<!doctype html><meta charset=utf-8><style>
      * { box-sizing:border-box }
      body { margin:0; color:white; font: 400 29px/1.42 Lato,sans-serif;
        background:radial-gradient(ellipse 55% 95% at 77% 44%,#6046ba 0%,#302466 48%,transparent 89%),
          linear-gradient(114deg,#100e24,#181432); }
      main { height:100vh; display:flex; align-items:center; position:relative; overflow:hidden }
      .rings { position:absolute; left:76%; top:50%; transform:translate(-50%,-50%);
        width:101vh; height:101vh; background:repeating-radial-gradient(circle,transparent 0 5.9vh,
          #d1bcff26 6vh,transparent 6.22vh); mask-image:radial-gradient(black 34%,transparent 71%) }
      article { position:absolute; left:7.3%; width:51% }
      .brand { display:flex; align-items:center; gap:12px; font-weight:900; font-size:40px; letter-spacing:-1.4px }
      .brand img { width:50px }
      h1 { font-size:80px; line-height:1.01; font-weight:900; letter-spacing:-3px; margin:54px 0 30px }
      span { color:#c3b4ff }
      p { color:#e2dff9; max-width:510px; margin:0 }
      .shot { position:absolute; left:76%; transform:translateX(-50%); max-width:38vw; height:91vh;
        border-radius:13px; box-shadow:0 0 0 1px #cec0ff60,0 26px 50px #0b082896 }
      .symbol { position:absolute; transform:translate(-50%,-50%); top:50%; left:76%; width:54vh }
      .word { margin-left:9vw; font-weight:900; letter-spacing:-.045em; font-size:24vh }
      .small .symbol,.small .rings { left:50% }
      .small .symbol { width:60vh }
      .small { background:radial-gradient(ellipse at center,#674bbc,#231b50 78%,#191333) }
    </style>${html}`);
    await page.evaluate(async () => {
      await document.fonts.ready;
      await Promise.all(Array.from(document.images, image => image.decode()));
      for (const element of document.querySelectorAll("article,article *,img,.word")) {
        const { top, bottom, left, right } = element.getBoundingClientRect();
        if (top < 0 || left < 0 || right > innerWidth || bottom > innerHeight ||
            element.scrollWidth > element.clientWidth + 1) throw Error("Store artwork overflow");
      }
    });
    await page.screenshot({ path: join(output, name + ".png") });
  }
  for (const [name, source, title, emphasis, detail] of shots) {
    const src = await png("docs/guide/images/" + source + ".png");
    await render(name, 1280, 800, `<main><div class="rings"></div><article>
      <div class="brand"><img src="${mark}">Keyvault</div>
      <h1>${title}<br><span>${emphasis}</span></h1><p>${detail}</p>
      </article><img class="shot" src="${src}"></main>`);
  }
  const logo = `<div class="rings"></div><img class="symbol" src="${mark}">`;
  await render("small-promo-440x280", 440, 280, `<main class="small">${logo}</main>`);
  await render("marquee-promo-1400x560", 1400, 560, `<main><div class="word">Keyvault</div>${logo}</main>`);
} finally {
  await browser.close();
}
