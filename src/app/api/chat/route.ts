import { handleChat } from "../../../chat/handler.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  return handleChat(request);
}

export function GET() {
  return new Response(null, { status: 405, headers: { Allow: "POST" } });
}
