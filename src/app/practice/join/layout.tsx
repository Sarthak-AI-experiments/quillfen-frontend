import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Join your practice call · Acme One",
  description: "Enter your name and phone to start your practice call.",
  robots: { index: false, follow: false },
};

export default function PracticeJoinLayout({ children }: { children: React.ReactNode }) {
  return children;
}
