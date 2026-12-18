import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: "YaMinion — редакторская среда",
  description: "Локальный RSS-архив, читалка и ручные AI-инструменты для редакции.",
  applicationName: "YaMinion",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="ru">
      <body>{children}</body>
    </html>
  );
}
