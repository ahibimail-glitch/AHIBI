import type { Metadata } from "next";
import SwitchArenaOrganiser from "@/components/SwitchArenaOrganiser";

export const metadata: Metadata = {
  title: "Switch Arena Organiser Dashboard | Ahibi",
  description: "Private Switch Arena table reservation dashboard.",
  robots: { index: false, follow: false },
};

export default function SwitchArenaOrganiserPage() {
  return <SwitchArenaOrganiser />;
}
