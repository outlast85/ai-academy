import type { Metadata } from "next";
import { Heebo } from "next/font/google";
// Clerk v7: SignedIn/SignedOut were replaced by <Show when="signed-in|signed-out">.
import { ClerkProvider, Show, SignInButton, UserButton } from "@clerk/nextjs";
import { heIL } from "@clerk/localizations";
import Link from "next/link";
import { chalkTitle } from "@/lib/fonts";
import "./globals.css";

const heebo = Heebo({ subsets: ["hebrew", "latin"] });

export const metadata: Metadata = {
  title: "AI Academy — לומדים AI בעברית",
  description: "מורה AI פרטי שמלמד אתכם בינה מלאכותית, צעד אחר צעד, בעברית.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <ClerkProvider
      localization={heIL}
      appearance={{
        // Clerk v7 variable names (colorForeground/colorInput/... — the v6
        // colorText/colorInputBackground names type-error or get ignored)
        variables: {
          colorPrimary: "#f7d774",
          colorPrimaryForeground: "#24402f",
          colorBackground: "#2c4a3c",
          colorForeground: "#f2efe6",
          colorMutedForeground: "#cfd8cc",
          colorInput: "#24402f",
          colorInputForeground: "#f2efe6",
          colorNeutral: "#f2efe6",
          borderRadius: "0.25rem",
        },
      }}
    >
      <html lang="he" dir="rtl">
        <body className={`${heebo.className} min-h-screen bg-room text-chalk antialiased`}>
          <header className="mx-auto flex max-w-5xl items-center justify-between px-4 py-4">
            <Link href="/" className={`${chalkTitle.className} text-3xl`}>
              AI Academy<span className="text-chalk-yellow">.</span>
            </Link>
            <nav className="flex items-center gap-4">
              <Link href="/catalog" className="text-sm text-chalk-dim hover:text-chalk">הקורסים</Link>
              <Show when="signed-in">
                <Link href="/dashboard" className="text-sm text-chalk-dim hover:text-chalk">האזור שלי</Link>
                <UserButton />
              </Show>
              <Show when="signed-out">
                <SignInButton mode="modal">
                  <button className="rounded bg-chalk-yellow px-3 py-1.5 text-sm font-bold text-board-deep">התחברות</button>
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
