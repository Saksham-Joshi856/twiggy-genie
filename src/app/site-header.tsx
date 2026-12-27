"use client";

import { usePathname } from "next/navigation";
import { useAccount } from "./account";
import { useOrders } from "./orders";
import { useCart } from "./cart";
import Link from "next/link";
import { Icon } from "./symbols";

export function SiteHeader() {
  const { user, city, ready, open } = useAccount();
  const orders = useOrders();
  const cart = useCart();
  const pathname = usePathname();
  const onHome = pathname === "/";
  const onGenie = pathname === "/genie";
  return (
    <header className="site-header">
      <div className="site-header-inner wrap">
        <Link className="brand" href={onHome ? "#top" : "/#top"} aria-label="Twiggy Genie home">
          <span className="brand-mark" aria-hidden="true" />
          <span>Twiggy <span className="brand-accent">Genie</span></span>
        </Link>
        <nav className="main-nav" aria-label="Main navigation">
          <Link href={onHome ? "#top" : "/#top"} className={"nav-link" + (onHome ? " nav-link-active" : "")}>Home</Link>
          <Link href="/#dish-discovery" className="nav-link">Discover dishes</Link>
          <Link href="/#how-it-works" className="nav-link">Why Twiggy</Link>
          <Link href="/genie" className={"nav-link" + (onGenie ? " nav-link-active" : "")}>Genie chat</Link>
        </nav>
        <div className="account-tools">
          <Link className="genie-quick-link" href="/genie" aria-label="Genie chat" title="Genie chat">
            <Icon name="spark" size={17} />
            <span>Genie</span>
          </Link>
          <Link className="location-pill" href={onGenie ? "/#dish-discovery" : "#dish-discovery"}>
            <Icon name="pin" size={17} />
            <span><strong>{city}</strong><small>Browse dishes</small></span>
            <Icon name="down" size={15} />
          </Link>
          {user && <button type="button" className="orders-open" aria-label="Your orders"
            onClick={() => orders()}><Icon name="orders" size={20} /><span>Orders</span></button>}
          <button type="button" className="cart-open" onClick={cart.show} disabled={!ready}
            aria-label={user ? "Open cart, " + cart.count + " items" : "Sign in to view cart"}>
            <Icon name="cart" size={20} />
            {cart.count > 0 && <span className="cart-count">{cart.count > 99 ? "99+" : cart.count}</span>}
          </button>
          <button type="button" className="account-toggle" onClick={open} disabled={!ready}>
            {ready ? user ? "Profile" : "Sign in" : "…"}
          </button>
        </div>
      </div>
    </header>
  );
}
