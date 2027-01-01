import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Thaiship — Family relationships",
  description: "Explore your family story, one connection at a time.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
