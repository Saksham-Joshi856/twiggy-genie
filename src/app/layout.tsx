import type { Metadata, Viewport } from "next";
import { Inter, Plus_Jakarta_Sans } from "next/font/google";
import { GuestCityProvider } from "./account";
import { PromptProvider } from "./prompt-provider";
import "./globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter" });
const jakarta = Plus_Jakarta_Sans({ subsets: ["latin"], variable: "--font-jakarta" });

export const metadata: Metadata = {
  title: "Twiggy Genie | Thoughtful food discovery",
  icons: { icon: "/mark.svg" },
  description: "Explore dishes in six cities with dietary, allergen, budget, spice and estimated delivery filters.",
};

export const viewport: Viewport = { themeColor: "#FDF8F1" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-IN" className="bg-background">
      <body className={`${inter.variable} ${jakarta.variable} font-sans`}>
        <GuestCityProvider>
          <PromptProvider>{children}</PromptProvider>
        </GuestCityProvider>
      </body>
    </html>
  );
}
