import type { Metadata } from "next";
import { MapPinOff } from "lucide-react";
import Link from "next/link";
import { play } from "@/components/ui/button";
import { EmptyIcon } from "@/components/ui/Empty";

// Servie aussi devant la porte (chemins exemptés inconnus) : titre absolu, sans la marque.
export const metadata: Metadata = { title: { absolute: "Page introuvable" } };

// État vide d'une page entière (M .empty) : pictogramme, titre, phrase, le bouton de jeu vers les paquets.
export default function NotFound() {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-3 p-4 text-center animate-fade-in-up">
      <EmptyIcon icon={MapPinOff} />
      <h1 className="text-2xl font-bold md:text-3xl">Page introuvable</h1>
      <p className="max-w-[430px] text-sm text-[var(--color-foreground)]/70 sm:text-[15px]">
        Cette adresse ne mène à aucune page du jeu.
      </p>
      <Link href="/pulls" className={`${play} mt-3.5 max-sm:w-full`}>
        Retour aux paquets
      </Link>
    </main>
  );
}
