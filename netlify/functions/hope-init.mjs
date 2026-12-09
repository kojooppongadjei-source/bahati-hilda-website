// POST /api/hope/init  { name, anonymous, phone, email, amount, message } -> starts a Flutterwave checkout
import { json, fail, kv, safe, CURRENCY, MIN, MAX, FLW_PUBLIC, SITE, newTxRef, normalizePhone, validEmail } from "../lib/hope.mjs";

const handler = async (req) => {
  if (req.method !== "POST") return fail("Method not allowed", 405);
  const b = await req.json().catch(() => ({}));
  const name = String(b.name || "").trim().replace(/\s+/g, " ").slice(0, 80);
  const email = String(b.email || "").trim().toLowerCase().slice(0, 120);
  const phone = normalizePhone(b.phone);
  const amount = Math.round(Number(String(b.amount || "").replace(/[^\d.]/g, "")));
  const message = String(b.message || "").trim().slice(0, 300);

  if (name.length < 2) return fail("Enter your name. Tick “Give anonymously” if you don’t want it shown.");
  if (!phone) return fail("Enter a valid phone number, for example 0772 123 456.");
  if (!validEmail(email)) return fail("Enter a valid email address for your receipt.");
  if (!(amount >= MIN)) return fail(`The smallest online gift is UGX ${MIN.toLocaleString("en-US")}.`);
  if (amount > MAX) return fail("For gifts this large, please call +256 757 117 117.");
  const close = process.env.HOPE_CLOSE; // optional, e.g. 2026-12-20T23:59:00+03:00
  if (close && Date.now() > Date.parse(close)) return fail("Online giving for Hope for Life has closed. Thank you!", 409);

  const tx_ref = newTxRef();
  await kv.set(`d/${tx_ref}`, { tx_ref, name, anonymous: !!b.anonymous, phone, email, amount, currency: CURRENCY, message, status: "pending", created_at: new Date().toISOString() });
  return json({
    public_key: FLW_PUBLIC(), tx_ref, amount, currency: CURRENCY,
    redirect_url: `${SITE()}/hope-for-life/thank-you/?ref=${tx_ref}`,
    customer: { name, email, phone_number: phone },
  });
};
export default safe(handler);
export const config = { path: "/api/hope/init" };
