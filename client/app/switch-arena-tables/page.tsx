import type { Metadata } from "next";
import SwitchArenaTables from "@/components/SwitchArenaTables";

export const metadata: Metadata = {
  title: "Switch Arena Table Reservations | Ahibi",
  description: "Reserve a table for Switch Arena’s New Year’s Eve with The Afterparty Band on 31 December 2026. See package inclusions and choose your food.",
  robots: { index: false, follow: false },
};

export default function SwitchArenaTablesPage() {
  return <SwitchArenaTables />;
}

