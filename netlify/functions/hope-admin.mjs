// GET /api/hope/admin (header x-pin: ADMIN_PASSWORD) -> all gifts and totals
import { json, fail, safe, kv, isAdmin, confirmGift } from "../lib/hope.mjs";

const handler = async (req) => {
  if (!isAdmin(req)) { await new Promise((r) => setTimeout(r, 800)); return fail("Wrong password.", 401); }
  let gifts = await kv.all("d/");
  // Re-check recent unconfirmed gifts with Flutterwave (e.g. buyer closed the window after approving MoMo).
  const recent = gifts.filter((g) => g.status === "pending" && Date.now() - Date.parse(g.created_at) < 3 * 864e5).slice(0, 20);
  if (recent.length) {
    await Promise.all(recent.map((g) => confirmGift(g.tx_ref).catch(() => null)));
    gifts = await kv.all("d/");
  }
  gifts.sort((a, b) => (b.created_at || "").localeCompare(a.created_at || ""));
  const paid = gifts.filter((g) => g.status === "paid");
  return json({ totals: { gifts: paid.length, raised: paid.reduce((n, g) => n + Number(g.amount), 0) }, gifts });
};
export default safe(handler);
export const config = { path: "/api/hope/admin" };
