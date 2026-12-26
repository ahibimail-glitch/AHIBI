import type { Metadata } from "next";
import SwitchArenaTables from "@/components/SwitchArenaTables";

export const metadata: Metadata = {
  title: "Switch Arena | Table Booking Preview | Ahibi",
  description: "Interactive table booking review for Switch Arena.",
  robots: { index: false, follow: false },
};

export default function SwitchArenaTablesPage() {
  return <SwitchArenaTables />;
}

