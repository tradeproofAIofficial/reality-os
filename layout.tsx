import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "REALITY OS — Reality Passport",
  description: "A living, evidence-backed history of the physical world."
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
