import Image from "next/image";
import Link from "next/link";
import { Icon } from "./symbols";

const capabilities = [
  { title: "Dietary filters", detail: "Choose a food preference", icon: "check" as const },
  { title: "Allergen exclusions", detail: "Filter declared catalogue tags", icon: "check" as const },
  { title: "Budget & delivery", detail: "Set your price and time limits", icon: "clock" as const },
];

export function HomeHero() {
  return (
    <>
      <section className="hero wrap" id="top" aria-labelledby="hero-title">
        <div className="hero-copy">
          <p className="eyebrow"><span /> BENGALURU MENU, THOUGHTFULLY FILTERED</p>
          <h1 id="hero-title" className="font-serif text-pretty">Good food, matched to <span>what matters.</span></h1>
          <p className="hero-description">
            Find a dish that fits your taste, dietary preference, allergen exclusions, budget and estimated delivery time.
          </p>
          <div className="hero-actions">
            <Link className="button-primary" href="#dish-discovery">Find your next meal <span aria-hidden="true">↗</span></Link>
            <Link className="button-secondary" href="#how-it-works">See how it works</Link>
          </div>
          <div className="hero-proof" aria-label="Search filters available">
            <span className="proof-mark"><Icon name="check" size={16} /></span>
            <p><strong>Real catalogue results</strong><span>Filters are checked against listed menu data</span></p>
          </div>
        </div>

        <div className="hero-visual">
          <div className="photo-halo" aria-hidden="true" />
          <figure className="hero-photo">
            <Image
              src="/hero-meal.png"
              alt="Golden masala dosa with coconut chutney and sambar served on a banana leaf"
              fill
              priority
              sizes="(max-width: 760px) 88vw, 42vw"
            />
          </figure>
          <div className="hero-note">
            <span className="hero-note-icon"><Icon name="sliders" size={18} /></span>
            <span><strong>Your filters, your call</strong><small>Diet · allergens · budget · ETA</small></span>
          </div>
          <p className="photo-caption">A little more considered.<br /><span>A lot more you.</span></p>
        </div>
      </section>

      <section className="capabilities wrap" id="how-it-works" aria-label="How dish discovery works">
        {capabilities.map((item) => (
          <article className="capability" key={item.title}>
            <span className="capability-icon"><Icon name={item.icon} size={19} /></span>
            <div><h2>{item.title}</h2><p>{item.detail}</p></div>
          </article>
        ))}
      </section>
    </>
  );
}
