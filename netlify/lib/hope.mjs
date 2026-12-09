// Embellish Altar — online giving: tithe, offering, thanksgiving, and Project: Hope for Life.
// (Started for the Hope for Life Christmas 2026 outreach; the store name is kept so earlier gifts stay in one place.)
// Storage: Netlify Blobs store "hope-for-life-2026"
//   d/<tx_ref>   every donation attempt (pending / paid / failed)
//   l/<tx_ref>   confirm lock (written once, so a thank-you email is sent once)
// Payment: the site's existing Flutterwave account (FLW_PUBLIC_KEY / FLW_SECRET_KEY), in UGX.
// Email:   the site's existing mailbox (SMTP_USER / SMTP_PASSWORD), a thank-you receipt.
// Admin:   the site's existing ADMIN_PASSWORD.
import crypto from "node:crypto";
import { getStore } from "@netlify/blobs";
import nodemailer from "nodemailer";

const env = (k, d) => process.env[k] || d;

export const CAMPAIGN = {
  name: "Project: Hope for Life",
  org: "Embellish Altar",
  place: "Kigunga, Seeta",
  deadline: "Saturday 19 December 2026",
  contactPhone: "+256 757 117 117",
};
// Funds people can give to. Each gift records its fund; old gifts without one are Hope for Life.
export const FUNDS = {
  "hope-for-life": { label: "Hope for Life", line: "It will help feed, clothe and restore dignity to vulnerable families, the elderly and children through Embellish Altar's Hope for Life outreach.",
    verse: "“He that hath pity upon the poor lendeth unto the LORD; and that which he hath given will he pay him again.” Proverbs 19:17 (KJV)" },
  tithe: { label: "Tithe", line: "Thank you for honouring God with your tithe and partnering with the work of Embellish Altar.",
    verse: "“Bring ye all the tithes into the storehouse, that there may be meat in mine house, and prove me now herewith, saith the LORD of hosts, if I will not open you the windows of heaven, and pour you out a blessing.” Malachi 3:10 (KJV)" },
  offering: { label: "Offering", line: "Thank you for your offering and for partnering with the work of Embellish Altar.",
    verse: "“Every man according as he purposeth in his heart, so let him give; not grudgingly, or of necessity: for God loveth a cheerful giver.” 2 Corinthians 9:7 (KJV)" },
  thanksgiving: { label: "Thanksgiving", line: "Thank you for bringing your thanksgiving offering to the Lord with Embellish Altar.",
    verse: "“Enter into his gates with thanksgiving, and into his courts with praise: be thankful unto him, and bless his name.” Psalm 100:4 (KJV)" },
};
export const fundOf = (g) => (g && FUNDS[g.fund] ? g.fund : "hope-for-life");
export const CURRENCY = "UGX";
export const MIN = 5000, MAX = 50000000;
export const FLW_PUBLIC = () => env("FLW_PUBLIC_KEY", "FLWPUBK-0ca4b5cd4a979d874b5aafe0f61a23da-X");
export const SITE = () => env("SITE_URL", "https://bahatihildasabiti.com").replace(/\/$/, "");

export const json = (data, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
export const fail = (message, status = 400) => json({ error: message }, status);

// Built-in Blobs access first, then the site's NETLIFY_SITE_ID + NETLIFY_BLOBS_TOKEN (same as the ticketing).
const STORE = "hope-for-life-2026";
const routes = [
  () => getStore({ name: STORE }),
  () => getStore({ name: STORE, siteID: env("NETLIFY_SITE_ID"), token: env("NETLIFY_BLOBS_TOKEN") }),
];
let ri = 0, _s = null;
async function withStore(fn) {
  let last;
  for (let i = 0; i < routes.length; i++) {
    try { _s ||= routes[ri](); return await fn(_s); }
    catch (e) { last = e; console.error("Hope blobs route failed", ri, e?.message); ri = (ri + 1) % routes.length; _s = null; }
  }
  throw last;
}
export const kv = {
  get: (k) => withStore((s) => s.get(k, { type: "json" })),
  set: (k, v) => withStore((s) => s.setJSON(k, v)),
  create: async (k, v) => (await withStore((s) => s.setJSON(k, v, { onlyIfNew: true }))).modified,
  async all(prefix) {
    const { blobs } = await withStore((s) => s.list({ prefix }));
    const out = [];
    for (let i = 0; i < blobs.length; i += 25)
      out.push(...(await Promise.all(blobs.slice(i, i + 25).map((b) => kv.get(b.key)))).filter(Boolean));
    return out;
  },
};

export const safe = (h) => async (req, ctx) => {
  try { return await h(req, ctx); }
  catch (e) {
    console.error("Hope function error:", e?.name, e?.message, e?.stack);
    return json({ error: "We couldn’t start your gift just now. Please try again in a minute, or WhatsApp +256 757 117 117." }, 500);
  }
};

export function normalizePhone(raw = "") {
  let p = String(raw).replace(/[^\d+]/g, "");
  if (p.startsWith("+")) p = p.slice(1);
  if (p.startsWith("0") && p.length === 10) p = "256" + p.slice(1);
  if (p.length === 9 && p.startsWith("7")) p = "256" + p;
  return p.length >= 10 && p.length <= 15 ? p : null;
}
export const validEmail = (e = "") => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e);
export const newTxRef = () => `HFL-TX-${Date.now().toString(36)}-${crypto.randomBytes(4).toString("hex")}`;
export const validTxRef = (r) => /^HFL-TX-[a-z0-9]+-[0-9a-f]{8}$/.test(String(r || ""));

async function flwVerifyByRef(txRef) {
  const res = await fetch(`https://api.flutterwave.com/v3/transactions/verify_by_reference?tx_ref=${encodeURIComponent(txRef)}`, {
    headers: { authorization: `Bearer ${env("FLW_SECRET_KEY")}` },
  });
  const body = await res.json().catch(() => ({}));
  return body.status === "success" && body.data ? body.data : null;
}

// Check a gift with Flutterwave and record it. Safe to call any number of times (browser, webhook).
// -> { state: 'paid', gift } | { state: 'pending' } | { state: 'not_started' } | { state: 'failed', reason }
export async function confirmGift(txRef) {
  const row = await kv.get(`d/${txRef}`);
  if (!row) return { state: "failed", reason: "unknown_reference" };
  if (row.status === "paid") return { state: "paid", gift: row };

  const d = await flwVerifyByRef(txRef);
  if (!d) return { state: row.status === "failed" ? "failed" : "not_started" };
  if (d.status !== "successful") {
    if (d.status === "failed") { await kv.set(`d/${txRef}`, { ...row, status: "failed" }); return { state: "failed", reason: "payment_failed" }; }
    return { state: "pending" };
  }
  // Never trust the browser: record what actually arrived.
  if (d.tx_ref !== txRef || d.currency !== CURRENCY || Number(d.amount) < Number(row.amount)) {
    console.error("Gift mismatch", { txRef, amount: d.amount, currency: d.currency });
    await kv.set(`d/${txRef}`, { ...row, status: "failed", note: "amount_or_currency_mismatch" });
    return { state: "failed", reason: "amount_mismatch" };
  }
  const gift = { ...row, status: "paid", amount: Number(d.amount), payment_type: d.payment_type || null, flw_tx_id: d.id, paid_at: new Date().toISOString() };
  const first = await kv.create(`l/${txRef}`, { at: gift.paid_at });
  if (first) {
    await kv.set(`d/${txRef}`, gift);
    await sendThankYou(gift).catch((e) => console.error("Thank-you email failed", e?.message));
  }
  return { state: "paid", gift: (await kv.get(`d/${txRef}`)) || gift };
}

let _mailer;
const mailer = () => (_mailer ||= nodemailer.createTransport({
  host: "smtp.privateemail.com", port: 465, secure: true,
  auth: { user: env("SMTP_USER", "info@bahatihildasabiti.com"), pass: env("SMTP_PASSWORD") },
}));
const esc = (s = "") => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
export const ugx = (n) => `UGX ${Number(n).toLocaleString("en-US")}`;

async function sendThankYou(g) {
  if (!env("SMTP_PASSWORD") || !g.email) return;
  const first = esc((g.name || "friend").split(" ")[0]);
  const f = FUNDS[fundOf(g)];
  const what = fundOf(g) === "hope-for-life" ? "gift to Hope for Life" : f.label.toLowerCase();
  const html = `<!doctype html><html><body style="margin:0;background:#FBF6EF;font-family:Helvetica,Arial,sans-serif;color:#3A0D16">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="padding:28px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#fff;border-radius:18px;overflow:hidden">
<tr><td style="background:#6E1423;padding:26px 28px;color:#fff">
<div style="font-size:13px;color:#F1D79C">${CAMPAIGN.org}</div>
<div style="font-family:Georgia,serif;font-size:28px;line-height:1.15;margin-top:6px">${f.label}</div></td></tr>
<tr><td style="padding:26px 28px;font-size:16px;line-height:1.6">
<p style="margin:0 0 14px">Dear ${first},</p>
<p style="margin:0 0 14px">We have received your ${what} of <b>${ugx(g.amount)}</b>. ${f.line}</p>
<p style="margin:0 0 14px;font-style:italic;color:#7A4A52">${f.verse}</p>
<p style="margin:0 0 6px;font-size:14px;color:#7A4A52">Receipt reference: ${esc(g.tx_ref)}</p>
<p style="margin:0;font-size:14px;color:#7A4A52">Questions? Call or WhatsApp ${CAMPAIGN.contactPhone}.</p>
</td></tr></table></td></tr></table></body></html>`;
  await mailer().sendMail({
    from: `"Embellish Altar" <${env("SMTP_USER", "info@bahatihildasabiti.com")}>`,
    to: g.email,
    subject: `Thank you: ${fundOf(g) === "hope-for-life" ? "Hope for Life gift" : f.label} received (${ugx(g.amount)})`,
    html,
    text: `Dear ${(g.name || "friend").split(" ")[0]},\n\nWe have received your ${what} of ${ugx(g.amount)}. ${f.line}\n\n${f.verse}\n\nReceipt reference: ${g.tx_ref}\nQuestions? ${CAMPAIGN.contactPhone}`,
  });
}

const safeEqual = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
export const isAdmin = (req) => !!env("ADMIN_PASSWORD") && safeEqual(env("ADMIN_PASSWORD"), req.headers.get("x-pin") || "");
