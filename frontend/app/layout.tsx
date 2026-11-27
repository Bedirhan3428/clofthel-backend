import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Clofthel â€” Anime Ä°zlemenin En Sade Hali",
  description:
    "ReklamsÄ±z, hÄ±zlÄ± ve modern Android anime uygulamasÄ±. Bulut senkronizasyonu, akÄ±llÄ± oynatÄ±cÄ± ve otomatik OTA gÃ¼ncellemelerle Clofthel v1.8.0.",
  icons: {
    icon: "/mainLogo.png",
    apple: "/mainLogo.png",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="tr"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col bg-[#0a0a0c] text-[#f5f5f7]">
        {children}
      </body>
    </html>
  );
}
