import { handleAccount } from "../../../../auth/handlers.ts";
import { accounts } from "../../../../lib/accounts.ts";

type Context = { params: Promise<{ action: string }> };

export async function GET(request: Request, context: Context) {
  const { action } = await context.params;
  if (action === "tokens") return handleAccount(request, "listTokens", accounts);
  if (action !== "session") return new Response(null, { status: 404 });
  return handleAccount(request, action, accounts);
}

export async function POST(request: Request, context: Context) {
  const { action } = await context.params;
  if (action === "tokens") return handleAccount(request, "createToken", accounts);
  if (!["signup", "login", "logout"].includes(action)) return new Response(null, { status: 404 });
  return handleAccount(request, action, accounts);
}

export async function DELETE(request: Request, context: Context) {
  const { action } = await context.params;
  if (action !== "tokens") return new Response(null, { status: 404 });
  return handleAccount(request, "revokeToken", accounts);
}
