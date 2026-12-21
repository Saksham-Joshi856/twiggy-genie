import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Twiggy Genie | Find a dish",
  icons: { icon: "/mark.svg" },
  description: "Search the Bengaluru demo catalogue by diet, spice, budget and delivery time."
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="en-IN"><body>{children}</body></html>;
}
