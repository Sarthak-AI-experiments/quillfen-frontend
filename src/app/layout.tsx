import type { Metadata, Viewport } from "next";
import { AntdRegistry } from "@ant-design/nextjs-registry";
import { Providers } from "@/components/Providers";
import "./globals.css";

export const metadata: Metadata = {
  title: "Acme One",
  description: "Acme One — the internal workspace for requirements, talent, timesheets and people.",
  manifest: "/site.webmanifest",
  icons: {
    icon: [
      { url: "/favicon.png", type: "image/png", sizes: "32x32" },
      { url: "/icon-192.png", type: "image/png", sizes: "192x192" },
      { url: "/logo.svg", type: "image/svg+xml" },
    ],
    apple: "/apple-touch-icon.png",
  },
};

// Next 15 wants themeColor here, not in metadata.
export const viewport: Viewport = { themeColor: "#4f46e5" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        {/* Theme before paint: read the mirrored preference, resolve Auto on
            the IST clock (dark 19:00–07:00), set the class. No white flash. */}
        <script
          dangerouslySetInnerHTML={{ __html: `(function(){try{var p=localStorage.getItem('app.theme')||'auto';var d=p==='dark';if(p==='auto'){var h=+new Intl.DateTimeFormat('en-IN',{hour:'numeric',hour12:false,timeZone:'Asia/Kolkata'}).format(new Date());d=h>=19||h<7;}if(d)document.documentElement.classList.add('dark');}catch(e){}})();` }}
        />
      </head>
      <body>
        <AntdRegistry>
          <Providers>{children}</Providers>
        </AntdRegistry>
      </body>
    </html>
  );
}
