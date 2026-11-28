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
  title: "Clofthel — Anime İzlemenin En Sade Hali",
  description:
    "Reklamsız, hızlı ve modern Android anime uygulaması. Gerçek 2K AI (NPU/GPU), bulut senkronizasyonu ve otomatik OTA güncellemelerle Clofthel v1.9.0.",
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
