import { handleChat } from "../../../chat/handler.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const accountsModule = await import("../../../lib/accounts.ts");
  const conversationsModule = await import("../../../chat/prisma-conversations.ts");
  const approvalsModule = await import("../../../approvals/prisma-store.ts");
  return handleChat(request, {
    store: accountsModule.accounts,
    conversationStore: conversationsModule.createPrismaConversationStore(),
    approvalStore: approvalsModule.createPrismaApprovalStore()
  });
}

export function GET() {
  return new Response(null, { status: 405, headers: { Allow: "POST" } });
}
