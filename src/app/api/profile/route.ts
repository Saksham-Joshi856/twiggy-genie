import { handleAccount } from "../../../auth/handlers.ts";
import { accounts } from "../../../lib/accounts.ts";

export function GET(request: Request) {
  return handleAccount(request, "readProfile", accounts);
}

export function PUT(request: Request) {
  return handleAccount(request, "profile", accounts);
}
