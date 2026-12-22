import { handleAccount } from "../../../auth/handlers.ts";
import { accounts } from "../../../lib/accounts.ts";

export function PUT(request: Request) {
  return handleAccount(request, "profile", accounts);
}
