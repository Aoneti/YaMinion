import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: "YaMinion — помощник редакции",
  description: "Локальный архив новостей, удобная читалка и инструменты для подготовки редакционных черновиков.",
  applicationName: "YaMinion",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="ru">
      <body>{children}</body>
    </html>
  );
}
