import { CartProvider } from "./cart";
import { AccountProvider } from "./account";
import { DishSearch } from "./dish-search";
import { HomeHero } from "./home-hero";
import { SiteHeader } from "./site-header";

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
                <p className="eyebrow"><span /> YOUR MENU, YOUR WAY</p>
                <h2 id="discovery-title" className="font-serif text-balance">Find something worth sitting down for.</h2>
                <p>Choose your city and the filters that matter to you.</p>
              </div>
              <DishSearch />
            </div>
          </section>
        </main>
        <footer className="site-footer">
          <div className="wrap footer-inner"><span className="footer-brand">Twiggy<span>Genie</span></span><span>Thoughtful food discovery across six cities.</span></div>
        </footer>
      </CartProvider>
    </AccountProvider>
  );
}
