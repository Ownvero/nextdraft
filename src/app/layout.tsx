import type { Metadata } from "next";
import "@astryxdesign/core/reset.css";
import "@astryxdesign/core/astryx.css";
import "./globals.css";

export const metadata: Metadata = {
  title: "AskLibz Studio",
  description:
    "AskLibz personal multi-agent studio for YouTube, Instagram, and TikTok.",
  icons: {
    icon: "/asklibz-icon.png",
    apple: "/asklibz-icon.png",
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" data-theme="light">
      <body className="antialiased min-h-screen">
        {children}
      </body>
    </html>
  );
}
