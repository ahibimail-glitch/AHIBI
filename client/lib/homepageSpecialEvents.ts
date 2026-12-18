import type { Event } from "@/types/event"
import { getNextNuscMatchDate, NUSC_HOME_MATCH_POSTER } from "@/lib/nuscHomeMatches"

export const NUSC_HOME_MATCH_SERIES_ID = "nusc-home-match-series"
export const NUSC_HOME_MATCH_SERIES: Event = {
  _id: NUSC_HOME_MATCH_SERIES_ID,
  title: "Indian Football League: NUSC Home Matches",
  description: "Follow NUSC's home fixtures at Chümoukedima Football Stadium.",
  banner: NUSC_HOME_MATCH_POSTER,
  category: "Sports",
  startDate: `${getNextNuscMatchDate()}T18:30:00+05:30`,
  endDate: `${getNextNuscMatchDate()}T18:30:00+05:30`,
  location: { address: "Chümoukedima Football Stadium", city: "" },
  ticketTypes: [],
  status: "published",
  isFeatured: true,
  slug: "nusc-home-matches",
};

export const EUPHORIA_FESTIVAL_ID = "euphoria-festival-2026";
export const EUPHORIA_FESTIVAL: Event = {
  _id: EUPHORIA_FESTIVAL_ID,
  title: "Euphoria Festival 2026",
  description: "The first-ever festival in Nagaland \u2014 music, culture, sports & lifestyle. 27\u201329 December, Avora Resort, Ch\u00fcmoukedima.",
  banner: "/euphoria/euphoria-mobile.webp",
  category: "Music",
  startDate: "2026-12-27T10:00:00+05:30",
  endDate: "2026-12-29T23:00:00+05:30",
  location: { address: "Avora Resort, Seitheke Basa", city: "Ch\u00fcmoukedima" },
  ticketTypes: [{ name: "Festival Entry", price: 200, quantity: 1000 }],
  status: "published",
  isFeatured: true,
  slug: "euphoria-festival-2026",
};

