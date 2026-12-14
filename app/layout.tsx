import "./globals.css";
import type { Metadata, Viewport } from "next";

export const metadata: Metadata = {
  title: {
    default: "证件照工坊",
    template: "%s · 证件照工坊",
  },
  description: "AI 高清证件照制作与便利店贴边打印排版",
  applicationName: "证件照工坊",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "证件照工坊",
  },
  formatDetection: {
    telephone: false,
    email: false,
    address: false,
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
  viewportFit: "cover",
  themeColor: "#fafafc",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="zh-CN">
      <body>{children}</body>
    </html>
  );
}
