import type { Metadata } from "next";
import { Bricolage_Grotesque, Instrument_Sans } from "next/font/google";
import "./globals.css";
import { I18nProvider } from "@/components/i18n-provider";
import SiteHeader from "@/components/site-header";

const display = Bricolage_Grotesque({ subsets: ["latin"], variable: "--font-bricolage", display: "swap" });
const body = Instrument_Sans({ subsets: ["latin"], variable: "--font-instrument", display: "swap" });

export const metadata: Metadata = {
  title: "Wayo Ads · Invitations",
  description:
    "Préparer et suivre les invitations Instagram envoyées depuis un téléphone branché en USB. / Prepare and track Instagram invitations sent from a phone connected over USB.",
};

/** Applique le thème enregistré avant le premier rendu, pour éviter un flash. */
const THEME_SCRIPT = `try{if(localStorage.getItem("app-theme")==="light")document.documentElement.dataset.theme="light";}catch(e){}`;

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="fr" className={`${display.variable} ${body.variable} h-full antialiased`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body className="flex min-h-full flex-col bg-canvas text-ink">
        <I18nProvider>
          <SiteHeader />
          {children}
        </I18nProvider>
      </body>
    </html>
  );
}
