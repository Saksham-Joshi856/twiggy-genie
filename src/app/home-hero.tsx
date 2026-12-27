import Image from "next/image";
import { HeroPrompt } from "./hero-prompt";
import { Icon } from "./symbols";
import styles from "./home.module.css";

const assurances = [
  { title: "Dietary checks", detail: "Diet & declared allergens", icon: "leaf" },
  { title: "Budget controls", detail: "Your spending limits", icon: "wallet" },
  { title: "Delivery estimates", detail: "Prep time & travel", icon: "clock" },
  { title: "Human approval", detail: "You confirm every order", icon: "shield" }
] as const;

export function HomeHero() {
  return (
    <div className={styles.landing} id="top">
      <section className={styles.hero} aria-labelledby="hero-title">
        <div className={styles.copy}>
          <h1 id="hero-title">Good food starts<br /> with a <span>wish.
            <svg aria-hidden="true" viewBox="0 0 200 18" fill="currentColor">
              <path d="M2 14C40 0 149-5 198 10c3 1 2 4-2 3C139 5 67 8 5 18c-4 1-7-2-3-4Z" />
            </svg>
          </span></h1>
          <p>Tell Genie what you&apos;re craving. Discover meals that match your taste, diet, budget and delivery time.</p>
          <HeroPrompt />
        </div>
        <div className={styles.art} aria-hidden="true">
          <span className={styles.orbit} />
          <span className={styles.glint} />
          <span className={styles.glint} />
          <span className={styles.glint} />
          <Image src="/images/genie/genie-hero.webp" alt="" width={1225} height={1284}
            sizes="(max-width: 719px) 64vw, (max-width: 1299px) 37vw, 480px"
            loading="eager" fetchPriority="high" />
        </div>
      </section>
      <section id="how-it-works" aria-label="How Twiggy Genie works">
        <ul className={styles.assurances}>
          {assurances.map(item => (
            <li key={item.title}>
              <span className={styles.icon}><Icon name={item.icon} size={24} /></span>
              <div><h2>{item.title}</h2><p>{item.detail}</p></div>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
