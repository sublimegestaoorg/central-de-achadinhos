import type { Metadata, Viewport } from "next";
import {
  DM_Sans,
  Inter,
  Merriweather,
  Montserrat,
  Plus_Jakarta_Sans,
  Poppins,
} from "next/font/google";
import type { ReactNode } from "react";
import { PwaRegister } from "@/components/pwa-register";
import "./globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });
const plusJakartaSans = Plus_Jakarta_Sans({
  subsets: ["latin"],
  variable: "--font-plus-jakarta-sans",
  display: "swap",
});
const dmSans = DM_Sans({ subsets: ["latin"], variable: "--font-dm-sans", display: "swap" });
const poppins = Poppins({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-poppins",
  display: "swap",
});
const montserrat = Montserrat({
  subsets: ["latin"],
  variable: "--font-montserrat",
  display: "swap",
});
const merriweather = Merriweather({
  subsets: ["latin"],
  weight: ["400", "700"],
  variable: "--font-merriweather",
  display: "swap",
});

export const metadata: Metadata = {
  title: {
    default: "Central de Achadinhos",
    template: "%s | Central de Achadinhos",
  },
  description:
    "Sistema profissional para gerenciamento de links de afiliados, produtos e publicações em redes sociais.",
  applicationName: "Central de Achadinhos",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "Central de Achadinhos",
  },
  formatDetection: {
    telephone: false,
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
  themeColor: "#18181b",
};

const fontVariables = [
  inter.variable,
  plusJakartaSans.variable,
  dmSans.variable,
  poppins.variable,
  montserrat.variable,
  merriweather.variable,
].join(" ");

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="pt-BR" className={fontVariables}>
      <body className="min-h-screen bg-surface-muted text-slate-900 antialiased">
        <PwaRegister />
        {children}
      </body>
    </html>
  );
}
