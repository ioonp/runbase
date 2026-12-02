import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import "./globals.css";

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
  weight: ["400", "500", "600"],
});

const TAGLINE = "Stays for people who move.";

export const metadata: Metadata = {
  title: "mova",
  description: TAGLINE,
  applicationName: "mova",
  openGraph: { title: "mova", description: TAGLINE, siteName: "mova", type: "website" },
  twitter: { card: "summary", title: "mova", description: TAGLINE },
};

export const viewport: Viewport = {
  themeColor: "#FAF8F5",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className={`${inter.variable} antialiased`}>{children}</body>
    </html>
  );
}
