"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { destinations, type City } from "../commerce/preferences";
import { useAccount } from "./account";
import { useCart } from "./cart";
import { useOrders } from "./orders";
import { Icon } from "./symbols";

export function SiteHeader() {
  const { user, city, ready, open, changeCity } = useAccount();
  const orders = useOrders();
  const cart = useCart();
  const onGenie = usePathname() === "/genie";

  return (
    <header className="site-header">
      <div className="site-header-inner">
        <Link className="brand" href="/#top" aria-label="Twiggy Genie home">
          <span className="brand-mark" aria-hidden="true" />
          <span>Twiggy <span className="brand-accent">Genie</span></span>
        </Link>

        <div className="header-location">
          <Icon name="pin" size={19} />
          {user ? (
            <button type="button" aria-label={"Change delivery city in profile, currently " + city} onClick={open}>
              {city}
            </button>
          ) : (
            <select aria-label="Delivery city" value={city} disabled={!ready}
              onChange={event => changeCity(event.target.value as City)}>
              {Object.keys(destinations).map(name => <option key={name}>{name}</option>)}
            </select>
          )}
          <Icon name="down" size={16} />
        </div>

        <nav className="main-nav" aria-label="Main navigation">
          <Link href="/#dish-discovery" className="nav-link">Discover<span> food</span></Link>
          <Link href="/#how-it-works" className="nav-link">Why <span>Twiggy</span><span className="short-label">us</span></Link>
          <Link href="/genie" className="nav-genie" aria-current={onGenie ? "page" : undefined}>
            <Icon name="sparkles" size={18} /> Ask Genie
          </Link>
        </nav>

        <div className="account-tools">
          {user && (
            <button type="button" className="orders-open" aria-label="Your orders" onClick={() => orders()}>
              <Icon name="orders" size={20} /><span>Orders</span>
            </button>
          )}
          <button type="button" className="cart-open" onClick={cart.show} disabled={!ready}
            aria-label={user ? "Open cart, " + cart.count + " items" : "Sign in to view cart"}>
            <Icon name="cart" size={21} /><span className="cart-label">Cart</span>
            {cart.count > 0 && <span className="cart-count">{cart.count > 99 ? "99+" : cart.count}</span>}
          </button>
          <button type="button" className="account-toggle" onClick={open} disabled={!ready}>
            <Icon name="user" size={18} />{ready ? user ? "Profile" : "Sign in" : "…"}
          </button>
        </div>
      </div>
    </header>
  );
}
