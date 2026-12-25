import { resolveBaseUrl } from "./mcp-smoke.ts";

const baseUrl = resolveBaseUrl(process.env.BASE_URL);
const profile = { city: "Bengaluru", diet: "veg", allergens: ["peanut"], budget: 300 };

async function main() {
  const tokenResponse = await fetch(baseUrl + "/api/eval/token", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(profile)
  });
  if (!tokenResponse.ok) throw new Error("Token request failed: " + tokenResponse.status);
  const { token } = await tokenResponse.json() as { token: string };
  if (!/^eval_[\w-]{43}$/.test(token)) throw new Error("Invalid evaluation token.");

  const ordersResponse = await fetch(baseUrl + "/api/orders", {
    headers: { authorization: "Bearer " + token }
  });
  if (!ordersResponse.ok) throw new Error("Authenticated orders request failed: " + ordersResponse.status);

  console.log("Evaluation authentication smoke passed for " + baseUrl);
  console.log("No LLM completion request was made.");
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});