import type { Metadata } from "next";
import type { ReactNode } from "react";
import ThemeProvider from "@/components/theme-provider";
import { AuthProvider } from "@/lib/auth-client";
import "./globals.css";

export const metadata: Metadata = {
  title: "Annie's Speaking Hub",
  description: "英语作业提交与口语练习平台",
};

const themeInitScript = `(function(){try{var t=localStorage.getItem("annie-speaking-hub-theme");if(t!=="red-white"&&t!=="blue-white"&&t!=="blue-pink"){t="blue-pink"}document.documentElement.setAttribute("data-theme",t)}catch(e){document.documentElement.setAttribute("data-theme","blue-pink")}})();`;

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="zh-CN" className="h-full antialiased" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
      </head>
      <body className="min-h-full flex flex-col">
        <AuthProvider>
          <ThemeProvider />
          {children}
        </AuthProvider>
      </body>
    </html>
  );
}
