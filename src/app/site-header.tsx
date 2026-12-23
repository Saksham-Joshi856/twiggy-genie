"use client";

import { useAccount } from "./account";
import { useOrders } from "./orders";
import { useCart } from "./cart";
import Link from "next/link";
import { Icon } from "./symbols";

export function SiteHeader() {
  const { user, city, ready, open } = useAccount();
  const orders = useOrders();
  const cart = useCart();
  return (
    <header className="site-header">
      <div className="site-header-inner wrap">
        <Link className="brand" href="#top" aria-label="Twiggy Genie home">
          <span className="brand-mark" aria-hidden="true" />
          <span>Twiggy <span className="brand-accent">Genie</span></span>
        </Link>
        <nav className="main-nav" aria-label="Main navigation">
          <Link href="#top" className="nav-link nav-link-active">Home</Link>
          <Link href="#dish-discovery" className="nav-link">Discover dishes</Link>
          <Link href="#how-it-works" className="nav-link">Why Twiggy</Link>
        </nav>
        <div className="account-tools">
          <a className="location-pill" href="#dish-discovery">
            <Icon name="pin" size={17} />
            <span><strong>{city}</strong><small>Browse dishes</small></span>
            <Icon name="down" size={15} />
          </a>
          {user && <button type="button" className="orders-open" aria-label="Your orders"
            onClick={() => orders()}><Icon name="orders" size={20} /><span>Orders</span></button>}
          <button type="button" className="cart-open" onClick={cart.show} disabled={!ready}
            aria-label={user ? "Open cart, " + cart.count + " items" : "Sign in to view cart"}>
            <Icon name="cart" size={21} />
            {cart.count > 0 && <span>{cart.count > 99 ? "99+" : cart.count}</span>}
          </button>
          <button type="button" className="account-toggle" onClick={open} disabled={!ready}>
            {ready ? user ? "Profile" : "Sign in" : "…"}
          </button>
        </div>
      </div>
    </header>
  );
}
