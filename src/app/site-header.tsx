import Link from "next/link";
import { Icon } from "./symbols";

export function SiteHeader() {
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
        <a className="location-pill" href="#dish-discovery" aria-label="Search the Bengaluru demo catalogue">
          <Icon name="pin" size={17} />
          <span><strong>Bengaluru</strong><small>Demo location</small></span>
          <Icon name="down" size={15} />
        </a>
      </div>
    </header>
  );
}
