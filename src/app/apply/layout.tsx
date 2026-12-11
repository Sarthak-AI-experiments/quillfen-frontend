import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Careers · Acme Software",
  description: "Open roles at Acme Software across AI, data, cloud and engineering. Apply in two minutes — a recruiter reads every resume.",
  openGraph: {
    title: "Careers at Acme Software",
    description: "Open roles across AI, data, cloud and engineering. A recruiter reads every resume.",
    type: "website",
  },
  robots: { index: true, follow: true },
};

export default function ApplyLayout({ children }: { children: React.ReactNode }) {
  return children;
}
