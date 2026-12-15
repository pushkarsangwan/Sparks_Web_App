import type { Metadata, Viewport } from "next";
import { DM_Sans, JetBrains_Mono, Space_Grotesk } from "next/font/google";
import { Toaster } from "sonner";
import "./globals.css";

const spaceGrotesk = Space_Grotesk({
  subsets: ["latin"],
  variable: "--font-space-grotesk",
  display: "swap",
});

const dmSans = DM_Sans({
  subsets: ["latin"],
  variable: "--font-dm-sans",
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-jetbrains-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: {
    default: "Sparks — Where projects begin.",
    template: "%s · Sparks",
  },
  description:
    "A college social app where vague ideas turn into concrete Sparks. Share ideas, filter by category, and chat with founders right from the feed.",
  icons: {
    icon: "/sparks-logo.png",
    apple: "/sparks-logo.png",
  },
};

export const viewport: Viewport = {
  themeColor: "#0A0A0A",
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${spaceGrotesk.variable} ${dmSans.variable} ${jetbrainsMono.variable}`}
    >
      <head>
        {/* Apply the saved theme before first paint to avoid a light/dark flash */}
        <script
          dangerouslySetInnerHTML={{
            __html: `try{var t=localStorage.getItem("sparks_theme")||"dark";document.documentElement.setAttribute("data-theme",t);}catch(e){}`,
          }}
        />
      </head>
      <body className="font-[family-name:var(--font-dm-sans)] antialiased bg-[var(--bg)] text-[var(--fg)]">
        {children}
        <Toaster
          position="bottom-right"
          theme="system"
          toastOptions={{
            classNames: {
              toast: "bg-[var(--bg-elevated)] border-[var(--border)] text-[var(--fg)]",
              description: "text-[var(--fg-secondary)]",
            },
          }}
        />
      </body>
    </html>
  );
}