import type { Metadata } from "next";
import SwitchArenaTables from "@/components/SwitchArenaTables";

export const metadata: Metadata = {
  title: "Switch Arena Table Reservations | Ahibi",
  description: "Choose your Switch Arena table, package and food selections.",
  robots: { index: false, follow: false },
};

export default function SwitchArenaTablesPage() {
  return <SwitchArenaTables />;
}

