import { accounts } from "../../../lib/accounts.ts";
import { getPrisma } from "../../../lib/prisma.ts";
import { readSearchCatalogue } from "../../../lib/search-catalogue.ts";
import { handleSearch } from "./handler.ts";

export const runtime = "nodejs";

export function POST(request: Request) {
  return handleSearch(request, city => readSearchCatalogue(getPrisma(), city), accounts);
}
