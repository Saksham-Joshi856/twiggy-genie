"use client";

import { useRef, useState } from "react";
import { useAccount } from "./account";
import { Icon } from "./symbols";

const endpoint = "https://twiggy-genie-ebon.vercel.app/mcp";
const tools = [
  "search_restaurants", "get_menu", "add_to_cart", "view_cart",
  "preview_order", "place_order", "track_order", "cancel_order"
];

export function McpSection() {
  const { ready, user, open } = useAccount();
  const field = useRef<HTMLInputElement>(null);
  const [status, setStatus] = useState("");

  async function copy() {
    try {
      await navigator.clipboard.writeText(endpoint);
      setStatus("Endpoint copied");
    } catch {
      field.current?.select();
      setStatus("Select and copy the endpoint manually.");
    }
  }

  return (
    <section className="mcp wrap" id="mcp" aria-labelledby="mcp-heading">
      <div>
        <h2 id="mcp-heading">Connect via MCP</h2>
        <p>Explore menus, manage a cart and track simulated orders from a compatible AI client.</p>
        <p>Use Streamable HTTP with a custom Bearer authorization header. Create a personal token in
          {" "}<button disabled={!ready} onClick={open}>{user ? "Profile" : "Sign in → Profile"}</button>
          {" "}→ Manage API tokens. Keep it private.</p>
      </div>
      <div>
        <label htmlFor="endpoint">Remote endpoint</label>
        <div className="endpoint">
          <input id="endpoint" ref={field} value={endpoint} readOnly onFocus={event => event.target.select()} />
          <button onClick={copy} aria-label="Copy endpoint"><Icon name="copy" size={16} /> Copy</button>
        </div>
        <div role="status">{status}</div>
        <ul aria-label="Eight MCP tools">{tools.map(tool => <li key={tool}><code>{tool}</code></li>)}</ul>
      </div>
    </section>
  );
}
