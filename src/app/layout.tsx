import type { Metadata, Viewport } from "next";
import { Inter, Poppins } from "next/font/google";
import "./globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter" });
const poppins = Poppins({ subsets: ["latin"], variable: "--font-poppins", weight: ["500", "600", "700"] });

export const metadata: Metadata = {
  title: "Twiggy Genie | Thoughtful food discovery",
  icons: { icon: "/mark.svg" },
  description: "Explore Bengaluru menu dishes with dietary, allergen, budget, spice and estimated delivery filters.",
};

export const viewport: Viewport = { themeColor: "#FFF8EF" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="en-IN" className="bg-background"><body className={`${inter.variable} ${poppins.variable} font-sans`}>{children}</body></html>;
}
