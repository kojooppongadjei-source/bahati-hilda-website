// Closes the free planner download at 11:00 AM Kampala time (EAT, UTC+3), Sat 28 Nov 2026.
// After that, the PDF link sends people back to the planner page, which shows the paid option.
const DEADLINE = Date.parse("2026-11-28T11:00:00+03:00");

export default async (request: Request, context: { next: () => Promise<Response> }) => {
  if (Date.now() < DEADLINE) return context.next();
  return Response.redirect(new URL("/glory-blueprint-2027/planner/", request.url), 302);
};

export const config = { path: "/glory-blueprint-2027/planner/The_Glory_Blueprint_2027.pdf" };
