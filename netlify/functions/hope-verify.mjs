// POST /api/hope/verify  { tx_ref } -> checks with Flutterwave and records the gift once paid
import { json, fail, safe, confirmGift, validTxRef, FUNDS, fundOf } from "../lib/hope.mjs";

const handler = async (req) => {
  if (req.method !== "POST") return fail("Method not allowed", 405);
  const { tx_ref } = await req.json().catch(() => ({}));
  if (!validTxRef(tx_ref)) return fail("Invalid reference.");
  const r = await confirmGift(tx_ref);
  return json(r.state === "paid"
    ? { state: "paid", amount: r.gift.amount, name: r.gift.anonymous ? "" : r.gift.name, ref: r.gift.tx_ref, fund: fundOf(r.gift), fundLabel: FUNDS[fundOf(r.gift)].label }
    : { state: r.state, reason: r.reason });
};
export default safe(handler);
export const config = { path: "/api/hope/verify" };
