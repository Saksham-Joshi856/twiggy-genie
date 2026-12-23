import { accounts } from "../../lib/accounts.ts";
import { handleMcpRequest } from "../../mcp/handler.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function POST(request: Request) {
  return handleMcpRequest(request, accounts);
}

export { POST as GET, POST as DELETE, POST as PUT, POST as PATCH };
