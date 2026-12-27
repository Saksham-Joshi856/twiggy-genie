import { CartProvider } from "./cart";
import { AccountProvider } from "./account";
import { DishSearch } from "./dish-search";
import { HomeHero } from "./home-hero";
import Link from "next/link";
import { Icon } from "./symbols";
import { McpSection } from "./mcp-section";
import "./discovery.css";
import { SiteHeader } from "./site-header";

const steps = [
  ["sparkles", "Describe your craving", "Tell Genie your tastes, budget and delivery time."],
  ["search", "Find matching dishes", "Genie checks your limits against the catalogue."],
  ["shield", "Review and approve", "Only you can authorize the order. Above ₹2,000, confirm twice."],
  ["clock", "Track your order", "Follow your simulated delivery in Orders."]
] as const;

export default function Home() {
  return (
    <AccountProvider>
      <CartProvider>
        <SiteHeader />
        <main>
          <HomeHero />
          <section className="discovery-section" id="dish-discovery" aria-labelledby="discovery-title">
            <div className="wrap">
              <div className="section-heading">
                <h2 id="discovery-title" className="text-balance">What are you craving?</h2>
                <p>Pick a cuisine or explore all matches.</p>
              </div>
              <DishSearch />
            </div>
          </section>
          <section id="how-it-works" className="how wrap" aria-labelledby="steps-title">
            <h2 id="steps-title">How Genie works</h2>
            <ol>{steps.map(([icon, title, text], i) => (
              <li key={title}>
                <span><Icon name={icon} size={24} /></span>
                <h3>{i + 1}. {title}</h3>
                <p>{text}</p>
              </li>
            ))}</ol>
          </section>
          <McpSection />
        </main>
        <footer className="site-footer">
          <div className="wrap">
            <div className="footer-links">
              <Link className="brand" href="#top"><span className="brand-mark" />Twiggy Genie</Link>
              <nav aria-label="Footer">
                <Link href="#dish-discovery">Discover food</Link>
                <Link href="/genie">Ask Genie</Link>
                <Link href="#mcp">MCP integration</Link>
                <a href="https://github.com/Saksham-Joshi856/twiggy-genie">GitHub ↗</a>
              </nav>
            </div>
            <p>Simulated ordering and delivery. No real payment or dispatch.</p>
          </div>
        </footer>
      </CartProvider>
    </AccountProvider>
  );
}
