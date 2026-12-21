import type { Metadata } from "next";
import Link from "next/link";
import { Disc3, Library, ListMusic, Mic2, Settings, Smartphone } from "lucide-react";
import "./globals.css";

export const metadata: Metadata = {
  title: "SyncKaraoke AI",
  description: "AI-powered karaoke and dual-device synchronized lyrics workstation",
};

const NAV_ITEMS = [
  { href: "/", label: "Studio", icon: Mic2 },
  { href: "/library", label: "Library", icon: Library },
  { href: "/playlists", label: "Playlists", icon: ListMusic },
  { href: "/settings", label: "Settings", icon: Settings },
  { href: "/mobile", label: "Mobile Preview", icon: Smartphone },
];

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-stage-bg text-zinc-100">
        <div className="flex min-h-screen">
          <aside className="hidden w-60 shrink-0 border-r border-stage-border bg-stage-surface p-5 md:flex md:flex-col">
            <Link href="/" className="mb-8 flex items-center gap-2.5 text-lg font-semibold tracking-tight">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-cyan-500/15 text-stage-accent">
                <Disc3 className="h-5 w-5" />
              </span>
              <span>
                SyncKaraoke <span className="text-stage-accent">AI</span>
              </span>
            </Link>

            <nav className="space-y-1">
              {NAV_ITEMS.map(({ href, label, icon: Icon }) => (
                <Link
                  key={href}
                  href={href}
                  className="flex items-center gap-3 rounded-lg px-3 py-2 text-sm text-zinc-300 transition hover:bg-stage-card hover:text-white"
                >
                  <Icon className="h-4 w-4 text-zinc-400" />
                  {label}
                </Link>
              ))}
            </nav>

            <div className="mt-auto rounded-xl border border-stage-border bg-stage-card p-3 text-xs text-zinc-400">
              <p className="font-medium text-zinc-200">Instrumental Sync Engine</p>
              <p className="mt-1">Offline-first • Master Web Audio clock • QR mobile lyrics</p>
            </div>
          </aside>

          <main className="flex-1 overflow-x-hidden">{children}</main>
        </div>
      </body>
    </html>
  );
}
