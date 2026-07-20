import type { Metadata } from "next";
import { Heebo } from "next/font/google";
// Clerk v7: SignedIn/SignedOut were replaced by <Show when="signed-in|signed-out">.
import { ClerkProvider, Show, SignInButton, UserButton } from "@clerk/nextjs";
import { heIL } from "@clerk/localizations";
import Link from "next/link";
import "./globals.css";

const heebo = Heebo({ subsets: ["hebrew", "latin"] });

export const metadata: Metadata = {
  title: "AI Academy — לומדים AI בעברית",
  description: "מורה AI פרטי שמלמד אתכם בינה מלאכותית, צעד אחר צעד, בעברית.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <ClerkProvider localization={heIL}>
      <html lang="he" dir="rtl">
        <body className={`${heebo.className} min-h-screen bg-zinc-950 text-zinc-100 antialiased`}>
          <header className="mx-auto flex max-w-5xl items-center justify-between px-4 py-4">
            <Link href="/" className="text-lg font-bold">AI Academy</Link>
            <nav className="flex items-center gap-4">
              <Link href="/catalog" className="text-sm text-zinc-300 hover:text-white">הקורסים</Link>
              <Show when="signed-in">
                <Link href="/dashboard" className="text-sm text-zinc-300 hover:text-white">האזור שלי</Link>
                <UserButton />
              </Show>
              <Show when="signed-out">
                <SignInButton mode="modal">
                  <button className="rounded-lg bg-white px-3 py-1.5 text-sm font-medium text-zinc-900">התחברות</button>
                </SignInButton>
              </Show>
            </nav>
          </header>
          <main className="mx-auto max-w-5xl px-4 py-8">{children}</main>
        </body>
      </html>
    </ClerkProvider>
  );
}
