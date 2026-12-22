import { handleAccount } from "../../../../auth/handlers.ts";
import { accounts } from "../../../../lib/accounts.ts";

export function POST(request: Request) {
  return handleAccount(request, "eval", accounts);
}
