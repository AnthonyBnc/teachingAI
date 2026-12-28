// Today's Gemini use (tokens, cost) and the daily cap, for the "Hạn mức AI" card.
import { report } from "@/lib/ai/usage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  return Response.json(await report(), { headers: { "Cache-Control": "no-store" } });
}
