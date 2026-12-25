import { handleCancellationRequest } from "../../../../approvals/handler.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// Cover the 15-second MCP tracking call timeout plus Neon read/write headroom.
export const maxDuration = 30;

export async function POST(request: Request) {
  const accountsModule = await import("../../../../lib/accounts.ts");
  const conversationsModule = await import("../../../../chat/prisma-conversations.ts");
  const approvalsModule = await import("../../../../approvals/prisma-store.ts");
  return handleCancellationRequest(request, {
    accounts: accountsModule.accounts,
    conversations: conversationsModule.createPrismaConversationStore(),
    approvals: approvalsModule.createPrismaApprovalStore()
  });
}

export function GET() {
  return new Response(null, { status: 405, headers: { Allow: "POST" } });
}
