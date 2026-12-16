"use client";

import { useState, useEffect, useRef } from "react";
import { useRouter, useParams } from "next/navigation";
import { toast } from "sonner";
import Image from "next/image";
import {
  Loader2,
  ArrowRight,
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  Check,
} from "lucide-react";
import Script from "next/script";

// UI Components
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import HMFTermsContent from "@/components/HMFTermsContent";
import HornbillFestivalTerms2026 from "@/components/HornbillFestivalTerms2026";
import Navbar from "@/app/Navbar";
import Footer from "@/app/Footer";
import CheckoutDetailedBreakdown from "@/components/CheckoutDetailedBreakdown";
import NuscPriceBreakdown from "@/components/NuscPriceBreakdown";
import {
  trackCheckoutStarted,
  trackPaymentFailed,
  trackPaymentSuccess,
  trackPurchase,
} from "@/lib/analytics/google-analytics";
import {
  runAfterRazorpay,
  setRazorpayCheckoutActive,
} from "@/lib/razorpayUi";
import {
  clearNuscCheckoutRequestId,
  getNuscCheckoutRequestId,
  getNuscMatchDateFromSlug,
  getNuscMatchPassSelectionUrl,
  getNuscMatchSlug,
  isNuscVenueOnlyMatch,
  isNuscVenueOnlyMatchday,
  normalizeNuscMatchDates,
} from "@/lib/nuscHomeMatches";
import {
  PAYMENT_RECEIVED_PENDING_MESSAGE,
  TICKET_CONFIRMATION_SUPPORT_MESSAGE,
  TICKET_SUCCESS_SUPPORT_MESSAGE,
} from "@/lib/ticketSupport";

// Types
interface TicketType {
  _id: string;
  name: string;
  price: number;
  basePrice?: number;
  quantity: number;
  sold: number;
  unlimited?: boolean;
  description: string;
  benefits?: string[];
  capacity: number;
  venueSalesOnly?: boolean;
  zones?: Array<{ name: string; capacity: number; available: number }>;
}

interface NuscSalesPauseState {
  paused: boolean;
  pausedCategories: string[];
  pausedMatchDates: string[];
  pausedMatchCategories: Record<string, string[]>;
}

interface Event {
  _id: string;
  slug?: string;
  title: string;
  description: string;
  banner: string;
  startDate: string;
  endDate: string;
  bookingEndTime?: string | null;
  allowMultipleDates?: boolean;
  activeDates?: string[];
  category: string;
  ticketTypes: TicketType[];
  convenience?: {
    percentage?: number;
    fixedAmount?: number;
    includeGst?: boolean;
    gstPercentage?: number;
  };
  location: {
    address: string;
    city: string;
  };
  isFreeEvent?: boolean;
  termsAndConditions?: string;
}

interface UserProfile {
  _id?: string;
  name: string;
  email: string;
  phone: string;
}

interface RazorpayResponse {
  razorpay_payment_id: string;
  razorpay_order_id: string;
  razorpay_signature: string;
}

const NUSC_PASS_TICKET_TYPE_NAMES: Record<string, string> = {
  "general-single": "General Pass",
  "premium-single": "Premium Pass",
  "suite-single": "United Suite — Single pass",
  "suite-single-match": "United Suite - Single Match",
  "suite-box-single": "United Suite — Full Box",
};

const getNuscBuyerTicketUnits = (ticketName: string, quantity: number) =>
  ticketName === NUSC_PASS_TICKET_TYPE_NAMES["suite-box-single"] ? quantity * 10 :
    ticketName === NUSC_PASS_TICKET_TYPE_NAMES["suite-single-match"] ? quantity * 8 : quantity;

export default function CheckoutPage() {
  const router = useRouter();
  const params = useParams();
  const eventId = params.id as string;
  const pendingTicketOrderStorageKey = `ahibiPendingTicketOrder:${eventId}`;

  const [event, setEvent] = useState<Event | null>(null);
  const [nuscPauseState, setNuscPauseState] = useState<NuscSalesPauseState | null>(null);
  const [nuscPauseStateReady, setNuscPauseStateReady] = useState(false);
  const isVenueOnlyNuscMatch = isNuscVenueOnlyMatch(getNuscMatchDateFromSlug(event?.slug) ?? "");
  const [user, setUser] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedTickets, setSelectedTickets] = useState<Map<string, { ticket: TicketType; quantity: number }>>(new Map());
  const [selectedGeneralZones, setSelectedGeneralZones] = useState<Record<string, string>>({});
  const [isSeatingMapOpen, setIsSeatingMapOpen] = useState(false);
  const [expandedTickets, setExpandedTickets] = useState<Set<string>>(new Set());
  const [isBooking, setIsBooking] = useState(false);
  const [isProcessingPayment, setIsProcessingPayment] = useState(false);
  const [paymentPending, setPaymentPending] = useState(false);
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [selectedHornbillDate, setSelectedHornbillDate] = useState("");
  const [selectedVisitDates, setSelectedVisitDates] = useState<string[]>([]);
  useEffect(() => {
    if (!event?.allowMultipleDates) return;
    const requested = (new URLSearchParams(window.location.search).get("visitDates") || "").split(",");
    const allowed = new Set((event.activeDates || []).map(date => date.slice(0, 10)));
    setSelectedVisitDates([...new Set(requested.filter(date => allowed.has(date)))].sort());
  }, [event?._id, event?.allowMultipleDates]);
  const [bookingError, setBookingError] = useState<string | null>(null);
  const [couponCode, setCouponCode] = useState("");
  const [couponApplying, setCouponApplying] = useState(false);
  const [couponError, setCouponError] = useState<string | null>(null);
  const [appliedCoupon, setAppliedCoupon] = useState<any | null>(null);
  const [termsModalOpen, setTermsModalOpen] = useState(false);
  const [currentStep, setCurrentStep] = useState(1);
  const checkoutStartedKeyRef = useRef<string | null>(null);
  const nuscPassPreselectionRef = useRef(false);
  const pendingNuscPassScrollRef = useRef<string | null>(null);
  const reviewStepRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const orderId = localStorage.getItem(pendingTicketOrderStorageKey);
    const token = localStorage.getItem("token");
    if (!orderId || !token) return;
    setPaymentPending(true);
    fetch(`${process.env.NEXT_PUBLIC_API_URL || "http://localhost:5000"}/api/payments/status/${encodeURIComponent(orderId)}`, {
      headers: { Authorization: `Bearer ${token}` },
    }).then(async (response) => {
      const status = await response.json();
      if (response.ok && status.success) {
        localStorage.removeItem(pendingTicketOrderStorageKey);
        router.push(`/events/${eventId}/bookings`);
      }
    }).catch(() => {
      // Keep checkout locked while a previously captured payment is unresolved.
    });
  }, [eventId, pendingTicketOrderStorageKey, router]);

  useEffect(() => {
    const ticketId = pendingNuscPassScrollRef.current;
    if (!ticketId) return;

    pendingNuscPassScrollRef.current = null;
    if (!window.matchMedia("(max-width: 639px)").matches) return;

    const frame = window.requestAnimationFrame(() => {
      const behavior = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
      document.getElementById(`nusc-ticket-${ticketId}`)?.scrollIntoView({ behavior, block: "center" });
    });

    return () => window.cancelAnimationFrame(frame);
  }, [selectedTickets]);

  useEffect(() => {
    if (currentStep !== 3) return;

    const frame = window.requestAnimationFrame(() => {
      const behavior = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
      reviewStepRef.current?.scrollIntoView({ behavior, block: "start" });
    });

    return () => window.cancelAnimationFrame(frame);
  }, [currentStep]);

  // HMF event state
  const [selectedCountry, setSelectedCountry] = useState('');
  const [selectedState, setSelectedState] = useState('');
  const [visitorType, setVisitorType] = useState('');

  const HMF_id = ["691b1066a9a25d4fec36f96c", "691b13caa9a25d4fec36fa70", "691b146fa9a25d4fec36fb25", "691b14f1a9a25d4fec36fbd7", "691b156ea9a25d4fec36fc8d", "691b15c5a9a25d4fec36fd3a", "691b15faa9a25d4fec36fd3f", "691b162ca9a25d4fec36fd44", "691b1771a9a25d4fec36feaf", "6927db2d2cd1c48b94f5b9e5", "6927f5532cd1c48b94f5bd94", "6927f5f02cd1c48b94f5be37", "6927f61d2cd1c48b94f5be3d", "6927f66e2cd1c48b94f5be88", "6927f69c2cd1c48b94f5be8c", "6927f6cf2cd1c48b94f5be91", "6927f7102cd1c48b94f5bedb", "6927f73c2cd1c48b94f5bee0", "6927f7a32cd1c48b94f5bf36", "6927f7dd2cd1c48b94f5bf3b"];
  const HF_id = ["6927db2d2cd1c48b94f5b9e5",
    + "6927f5532cd1c48b94f5bd94", "6927f5f02cd1c48b94f5be37", "6927f61d2cd1c48b94f5be3d", "6927f66e2cd1c48b94f5be88", "6927f69c2cd1c48b94f5be8c", "6927f6cf2cd1c48b94f5be91", "6927f7102cd1c48b94f5bedb", "6927f73c2cd1c48b94f5bee0", "6927f7a32cd1c48b94f5bf36", "6927f7dd2cd1c48b94f5bf3b"];

  const eventTitleForPricing = String(event?.title || "").toLowerCase();
  const is2026HornbillEvent = eventTitleForPricing.includes("2026") || String(event?.startDate || "").startsWith("2026-");
  const isHornbillMusicFestival = is2026HornbillEvent && eventTitleForPricing.includes("hornbill") && eventTitleForPricing.includes("music");
  const isHornbillDayFestival = is2026HornbillEvent && eventTitleForPricing.includes("hornbill") && eventTitleForPricing.includes("festival") && !isHornbillMusicFestival;
  const isHMFEvent = HMF_id.includes(eventId) || isHornbillMusicFestival;
  const isHFEvent = HF_id.includes(eventId) || isHornbillDayFestival;
  const hornbillFeeSplit = isHornbillMusicFestival
    ? { ticketFee: 150, sustainability: 50, total: 200 }
    : isHornbillDayFestival
      ? { ticketFee: 100, sustainability: 50, total: 150 }
      : null;
  const hornbillDateOptions = isHornbillMusicFestival
    ? Array.from({ length: 9 }, (_, index) => `2026-12-${String(index + 2).padStart(2, "0")}`)
    : isHornbillDayFestival
      ? Array.from({ length: 10 }, (_, index) => `2026-12-${String(index + 1).padStart(2, "0")}`)
      : [];
  const isSpecial = eventId === "68c2c33eb6ef88c76f50ce7c";
  const isAdmitEvent = eventId === "6ab29573107ecaa252c1d3be";
  const CHEESE_EVENT_ID = "6a28ecaba70d7b412aa9efb4";
  const CHEESE_GROUP_COUPONS: Record<string, string> = {
    GROUP10D1B1: "General Admission (June 26, BATCH 1)",
    GROUP10D1B2: "General Admission (June 26, BATCH 2)",
    GROUP10D2: "General Admission (June 27)",
  };

  const countries = [
    "India", "Afghanistan", "Bangladesh", "Bhutan", "Maldives", "Nepal", "Pakistan", "Sri Lanka",
    "China", "Japan", "South Korea", "Thailand", "Vietnam", "Indonesia", "Malaysia", "Singapore",
    "Philippines", "Myanmar", "Cambodia", "Laos", "Brunei", "Mongolia", "Taiwan",
    "United States", "Canada", "Mexico", "United Kingdom", "Germany", "France", "Italy", "Spain",
    "Netherlands", "Belgium", "Switzerland", "Austria", "Sweden", "Norway", "Denmark", "Finland",
    "Poland", "Czech Republic", "Hungary", "Romania", "Bulgaria", "Greece", "Turkey", "Russia",
    "Ukraine", "Belarus", "Estonia", "Latvia", "Lithuania", "Portugal", "Ireland", "Iceland",
    "Australia", "New Zealand"
  ];

  const statesByCountry: Record<string, string[]> = {
    India: [
      'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chhattisgarh', 'Goa', 'Gujarat',
      'Haryana', 'Himachal Pradesh', 'Jharkhand', 'Karnataka', 'Kerala', 'Madhya Pradesh',
      'Maharashtra', 'Manipur', 'Meghalaya', 'Mizoram', 'Nagaland', 'Odisha', 'Punjab',
      'Rajasthan', 'Sikkim', 'Tamil Nadu', 'Telangana', 'Tripura', 'Uttar Pradesh',
      'Uttarakhand', 'West Bengal', 'Delhi', 'Jammu and Kashmir'
    ],
  };

  const sortedCountries = Array.from(new Set(countries)).sort();
  const availableStates = statesByCountry[selectedCountry] || [];
  const sortedStates = [...availableStates].sort();

  const isHornbillTicket = isHFEvent || isHMFEvent;
  const isVisitorOriginComplete = visitorType === 'Local'
    ? selectedCountry === 'India' && selectedState === 'Nagaland'
    : visitorType === 'Domestic'
      ? selectedCountry === 'India' && Boolean(selectedState)
      : visitorType === 'International'
        ? Boolean(selectedCountry && selectedCountry !== 'India')
        : false;
  const isFormComplete = (!event?.allowMultipleDates || selectedVisitDates.length > 0) && (!isHornbillTicket || isVisitorOriginComplete) &&
    (!isHornbillTicket || Boolean(selectedHornbillDate));

  const bookingCutoff = (() => {
    if (!event) return null;
    const raw = event.bookingEndTime || event.endDate;
    if (!raw) return null;
    const dt = new Date(raw);
    if (isNaN(dt.getTime())) return null;
    return dt;
  })();

  const isBookingClosed = (() => {
    if (!bookingCutoff) return false;
    return new Date() > bookingCutoff;
  })();

  useEffect(() => {
    setSelectedCountry('');
    setSelectedState('');
  }, []);

  useEffect(() => {
    setSelectedState('');
  }, [selectedCountry]);

  useEffect(() => {
    const fetchEvent = async () => {
      try {
        setLoading(true);
        const response = await fetch(`/api/events/${eventId}`);
        if (!response.ok) throw new Error("Failed to fetch event");
        const data = await response.json();
        setEvent(data);
      } catch (err) {
        toast.error("Failed to load event details");
        router.push(`/events/${eventId}`);
      } finally {
        setLoading(false);
      }
    };

    const fetchProfile = async () => {
      try {
        const token = localStorage.getItem("token");
        if (!token) {
          toast.error("Please login to continue");
          router.push(`/auth?redirect=/events/${eventId}/checkout`);
          return;
        }

        const res = await fetch(`${process.env.NEXT_PUBLIC_API_URL}/api/auth/profile`, {
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
          },
        });
        const data = await res.json();

        if (!res.ok || !data.success) {
          localStorage.removeItem("token");
          toast.error("Session expired. Please login again");
          router.push(`/auth?redirect=/events/${eventId}/checkout`);
          return;
        }
        setUser(data.data.user);
      } catch (e) {
        toast.error("Authentication error");
        router.push(`/auth?redirect=/events/${eventId}/checkout`);
      }
    };

    fetchProfile();
    fetchEvent();
  }, [eventId, router]);

  useEffect(() => {
    if (!event?.slug?.startsWith("nusc-home-match-")) return;
    let cancelled = false;
    setNuscPauseStateReady(false);
    fetch(`${process.env.NEXT_PUBLIC_API_URL || "http://localhost:5000"}/api/nusc-home-matches/sales-status`, { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw new Error("Could not read ticket sales status");
        const payload = await response.json();
        if (!payload?.success || !payload?.data) throw new Error("Invalid ticket sales status");
        if (!cancelled) {
          setNuscPauseState(payload.data);
          setNuscPauseStateReady(true);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setNuscPauseState(null);
          setNuscPauseStateReady(true);
        }
      });
    return () => { cancelled = true; };
  }, [event?.slug]);

  useEffect(() => {
    if (!event?.slug?.startsWith("nusc-home-match-") || !nuscPauseStateReady || nuscPassPreselectionRef.current) return;
    const passId = new URLSearchParams(window.location.search).get("nuscPass");
    if (!passId) return;
    nuscPassPreselectionRef.current = true;

    const ticketName = NUSC_PASS_TICKET_TYPE_NAMES[passId];
    const ticket = ticketName
      ? event.ticketTypes.find((item) => item.name === ticketName)
      : undefined;

    const matchDate = getNuscMatchDateFromSlug(event.slug);
    const normalizeCategory = (value: string) => value.normalize("NFKC").replace(/[\u2010-\u2015\u2212]/g, "-").replace(/\s+/g, " ").trim().toLowerCase();
    const pausedTypes = [...(nuscPauseState?.pausedCategories || []), ...(nuscPauseState?.pausedMatchCategories?.[matchDate] || [])];
    const ticketPaused = !nuscPauseStateReady || !nuscPauseState || nuscPauseState.paused ||
      nuscPauseState.pausedMatchDates?.includes(matchDate) ||
      pausedTypes.some((name) => normalizeCategory(name) === normalizeCategory(ticketName || ""));
    if (!ticket || ticketPaused || (!ticket.unlimited && ticket.quantity <= ticket.sold)) {
      toast.error("That NUSC pass is not available for this match.");
      return;
    }

    pendingNuscPassScrollRef.current = ticket._id;
    setSelectedTickets((current) => {
      if (current.size > 0) return current;
      return new Map(current).set(ticket._id, { ticket, quantity: 1 });
    });
  }, [event, nuscPauseStateReady, nuscPauseState]);

  const dateMultiplier = event?.allowMultipleDates ? selectedVisitDates.length : 1;
  const subtotalAmount = Array.from(selectedTickets.values()).reduce((sum, item) => sum + (item.ticket.price * item.quantity), 0) * dateMultiplier;
  const baseSubtotalAmount = Array.from(selectedTickets.values()).reduce((sum, item) => {
    const base = typeof item.ticket.basePrice === "number" ? item.ticket.basePrice : item.ticket.price;
    return sum + (base * item.quantity);
  }, 0);
  const totalTicketQuantity = Array.from(selectedTickets.values()).reduce((sum, item) => sum + item.quantity, 0) * dateMultiplier;
  const discountAmount = appliedCoupon?.discountAmount || 0;
  const payableAmount = Math.max(0, subtotalAmount - discountAmount);

  const isFreeEvent = event?.isFreeEvent || false;
  const isNuscHomeMatchEvent = !!event?.slug?.startsWith("nusc-home-match-");
  const isNuscCategoryPaused = (ticketName: string) => {
    if (!isNuscHomeMatchEvent) return false;
    if (!nuscPauseStateReady || !nuscPauseState || !event?.slug) return true;
    const matchDate = getNuscMatchDateFromSlug(event.slug);
    const normalizeCategory = (value: string) => value.normalize("NFKC").replace(/[\u2010-\u2015\u2212]/g, "-").replace(/\s+/g, " ").trim().toLowerCase();
    const pausedTypes = [...(nuscPauseState.pausedCategories || []), ...(nuscPauseState.pausedMatchCategories?.[matchDate] || [])];
    return nuscPauseState.paused || nuscPauseState.pausedMatchDates?.includes(matchDate) === true ||
      pausedTypes.some((name) => normalizeCategory(name) === normalizeCategory(ticketName));
  };
  const hasPausedNuscSelection = isNuscHomeMatchEvent &&
    Array.from(selectedTickets.values()).some(({ ticket }) => isNuscCategoryPaused(ticket.name));
  const hasRequiredGeneralZones = Array.from(selectedTickets.entries()).every(([ticketId, item]) => {
    if (!isNuscHomeMatchEvent || item.ticket.name !== NUSC_PASS_TICKET_TYPE_NAMES["general-single"]) return true;
    const zone = item.ticket.zones?.find((area) => area.name === selectedGeneralZones[ticketId]);
    return !!zone && zone.available >= item.quantity;
  });

  const getAnalyticsEventPayload = () => {
    if (!event?._id || !event?.title) return null;

    return {
      event_id: event._id,
      event_name: event.title,
    };
  };

  const conveniencePercentage = event?.convenience?.percentage ?? 0;
  const convenienceFixedAmount = event?.convenience?.fixedAmount ?? 0;
  const includeConvenience = conveniencePercentage !== 0 || convenienceFixedAmount !== 0;
  const includeGst = event?.convenience?.includeGst ?? false;
  const gstPercentage = event?.convenience?.gstPercentage ?? 18;

  const getGroup10ValidationError = (codeToValidate?: string | null) => {
    const effectiveCode = (codeToValidate ?? couponCode ?? appliedCoupon?.code ?? "").trim().toUpperCase();
    const selectedItems = Array.from(selectedTickets.values());
    const getTicketQuantityByName = (ticketName: string) =>
      selectedItems
        .filter((item) => item.ticket.name.trim().toLowerCase() === ticketName.trim().toLowerCase())
        .reduce((sum, item) => sum + item.quantity, 0);

    if (eventId === CHEESE_EVENT_ID && CHEESE_GROUP_COUPONS[effectiveCode]) {
      if (totalTicketQuantity < 4) {
        return "Please select 4 or more tickets to apply this coupon";
      }

      return null;
    }

    if (
      (effectiveCode === "GROUP10D1" || effectiveCode === "GROUP10D2") &&
      eventId === "69e87ca50d43584f4c39846d"
    ) {
      const day1TicketName = "DAY 1 General Admission (SINGLE)";
      const day2TicketName = "DAY 2 General Admission (SINGLE)";
      const allowedCategories = new Set([
        day1TicketName.toLowerCase(),
        day2TicketName.toLowerCase(),
      ]);

      const hasInvalidSelectedCategory = selectedItems.some(
        (item) => !allowedCategories.has(item.ticket.name.trim().toLowerCase())
      );

      if (hasInvalidSelectedCategory) {
        return "This coupon is not applicable for selected ticket category";
      }

      const day1Quantity = getTicketQuantityByName(day1TicketName);
      const day2Quantity = getTicketQuantityByName(day2TicketName);
      const combinedQuantity = day1Quantity + day2Quantity;

      if (selectedItems.length > 0 && combinedQuantity === 0) {
        return "This coupon is not applicable for selected ticket category";
      }

      if (combinedQuantity < 4) {
        return "Please select 4 or more tickets to apply this coupon";
      }

      return null;
    }

    if (effectiveCode !== "GROUP10") return null;

    const generalAdmissionItems = selectedItems.filter((item) => {
      const name = item.ticket.name.trim().toLowerCase();
      return name === "general admission" || name.includes("general admission");
    });

    const generalAdmissionQuantity = generalAdmissionItems.reduce((sum, item) => sum + item.quantity, 0);

    const hasOnlyGeneralAdmissionTickets =
      selectedItems.length > 0 && generalAdmissionItems.length === selectedItems.length;

    if (!hasOnlyGeneralAdmissionTickets) {
      return "This coupon is only valid for General Admission tickets";
    }

    if (generalAdmissionQuantity < 4) {
      return "Please select 4 or more tickets to apply this coupon";
    }

    return null;
  };

  const getNormalizedSpecialGroupCouponCode = (code?: string | null) => {
    const normalized = (code ?? "").trim().toUpperCase();

    if (eventId === CHEESE_EVENT_ID && CHEESE_GROUP_COUPONS[normalized]) {
      return normalized;
    }

    if (eventId !== "69e87ca50d43584f4c39846d") return null;
    if (normalized === "GROUP10D1" || normalized === "GROUP10D2") return normalized;
    return null;
  };

  const getSpecialGroupDiscountAmount = () => {
    const amount = subtotalAmount * 0.1;
    return Number(amount.toFixed(2));
  };

  const getGroup10DiscountAmount = () => {
    const percentage = appliedCoupon?.discountPercentage ?? 10;
    return Math.round((subtotalAmount * percentage) / 100);
  };

  // If GROUP10 was applied, but the user later changes ticket selection below the rule,
  // remove the coupon immediately so the discount can't be used.
  useEffect(() => {
    if (!appliedCoupon) return;

    const validationError = getGroup10ValidationError(appliedCoupon.code);
    if (!validationError) return;

    setAppliedCoupon(null);
    setCouponError(validationError);
    toast.error(validationError);
  }, [selectedTickets, appliedCoupon]);

  useEffect(() => {
    if (!appliedCoupon) return;

    const specialCouponCode = getNormalizedSpecialGroupCouponCode(appliedCoupon.code);
    if (!specialCouponCode) return;

    const recalculatedDiscountAmount = getSpecialGroupDiscountAmount();
    if (appliedCoupon.discountAmount === recalculatedDiscountAmount) return;

    setAppliedCoupon((prev: any) => {
      if (!prev) return prev;
      return {
        ...prev,
        code: specialCouponCode,
        discountPercentage: 10,
        discountAmount: recalculatedDiscountAmount,
      };
    });
  }, [selectedTickets, subtotalAmount, appliedCoupon, eventId]);

  useEffect(() => {
    if (!appliedCoupon) return;
    if (appliedCoupon.code?.trim().toUpperCase() !== "GROUP10") return;

    const recalculatedDiscountAmount = getGroup10DiscountAmount();
    if (appliedCoupon.discountAmount === recalculatedDiscountAmount) return;

    setAppliedCoupon((prev: any) => {
      if (!prev) return prev;
      return {
        ...prev,
        discountAmount: recalculatedDiscountAmount,
      };
    });
  }, [selectedTickets, subtotalAmount, appliedCoupon]);

  // Add free ticket for RSVP events
  useEffect(() => {
    if (event && isFreeEvent && event.ticketTypes.length === 0) {
      // Auto-add a free ticket type for RSVP events
      const freeTicket: TicketType = {
        _id: 'free-rsvp-ticket',
        name: 'Free RSVP',
        price: 0,
        quantity: 1000, // Large number for unlimited RSVP
        sold: 0,
        description: 'Free RSVP ticket for this event',
        capacity: 1,
        benefits: ['Free entry to the event']
      };
      setEvent({
        ...event,
        ticketTypes: [freeTicket]
      });
    }
  }, [event, isFreeEvent]);

  const toggleTicketExpansion = (ticketId: string) => {
    setExpandedTickets(prev => {
      const newSet = new Set(prev);
      if (newSet.has(ticketId)) {
        newSet.delete(ticketId);
      } else {
        newSet.add(ticketId);
      }
      return newSet;
    });
  };

  const handleAddTicket = (ticket: TicketType) => {
    if (!isFormComplete) {
      toast.error((isHFEvent || isHMFEvent) && !selectedHornbillDate ? "Please select the festival date first" : isHMFEvent ? "Please select your visitor type and origin first" : "Please fill in all required fields");
      return;
    }

    // For free RSVP events, allow only 1 ticket per user
    if (isFreeEvent && ticket.price === 0) {
      const currentItem = selectedTickets.get(ticket._id);
      if (currentItem && currentItem.quantity >= 1) {
        toast.error("Only 1 RSVP ticket allowed per user");
        return;
      }
    }

    const currentItem = selectedTickets.get(ticket._id);
    const currentQuantity = currentItem?.quantity || 0;
    const newQuantity = currentQuantity + 1;

    // Check availability
    if (!ticket.unlimited && newQuantity > ticket.quantity - ticket.sold) {
      toast.error("No more tickets available");
      return;
    }
    if (isNuscHomeMatchEvent && ticket.name === NUSC_PASS_TICKET_TYPE_NAMES["general-single"]) {
      const selectedZone = ticket.zones?.find((area) => area.name === selectedGeneralZones[ticket._id]);
      if (selectedZone && newQuantity > selectedZone.available) {
        toast.error(`Only ${selectedZone.available} seat(s) remain in ${selectedZone.name} for this match`);
        return;
      }
    }

    // Check 10 ticket limit (only for paid events)
    if (!isFreeEvent) {
      const totalBuyerUnits = Array.from(selectedTickets.values()).reduce((sum, item) => (
        sum + (isNuscHomeMatchEvent
          ? getNuscBuyerTicketUnits(item.ticket.name, item.quantity)
          : item.quantity)
      ), 0);
      const requestedBuyerUnits = isNuscHomeMatchEvent
        ? getNuscBuyerTicketUnits(ticket.name, 1)
        : 1;
      if (totalBuyerUnits + requestedBuyerUnits > 10) {
        toast.error(isNuscHomeMatchEvent
          ? "You can buy up to 10 match tickets, including Suite seats"
          : "You can add up to 10 tickets only");
        return;
      }
    }

    setSelectedTickets(prev => new Map(prev).set(ticket._id, { ticket, quantity: newQuantity }));
    toast.success(isFreeEvent ? `RSVP confirmed for ${ticket.name}` : `Added ${ticket.name}`);
  };

  const handleRemoveTicket = (ticketId: string) => {
    const currentItem = selectedTickets.get(ticketId);
    if (!currentItem) return;

    const newQuantity = currentItem.quantity - 1;
    if (newQuantity === 0) {
      setSelectedTickets(prev => {
        const newMap = new Map(prev);
        newMap.delete(ticketId);
        return newMap;
      });
      setSelectedGeneralZones((prev) => {
        const next = { ...prev };
        delete next[ticketId];
        return next;
      });
    } else {
      setSelectedTickets(prev => new Map(prev).set(ticketId, { ticket: currentItem.ticket, quantity: newQuantity }));
    }
  };

  const handleApplyCoupon = async () => {
    try {
      setCouponApplying(true);
      setCouponError(null);
      const token = localStorage.getItem("token");
      if (!token) {
        setCouponError("Please log in to apply coupon");
        toast.error("Please log in to apply coupon");
        return;
      }
      if (!event?._id) return;

      const group10ValidationError = getGroup10ValidationError(couponCode);
      if (group10ValidationError) {
        setAppliedCoupon(null);
        setCouponError(group10ValidationError);
        toast.error(group10ValidationError);
        return;
      }

      const tickets = Array.from(selectedTickets.values()).map(item => ({
        ticketType: item.ticket.name,
        ticketTypeId: item.ticket._id,
        quantity: item.quantity,
        price: item.ticket.price,
      }));
      const apiBase = (typeof window !== 'undefined' && window.location?.origin) ? window.location.origin : (process.env.NEXT_PUBLIC_API_URL || "http://localhost:5000");
      const res = await fetch(`${apiBase}/api/coupons/validate`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ code: couponCode, eventId: event._id, tickets }),
      });
      const data = await res.json();
      if (!res.ok || !data.valid) {
        setAppliedCoupon(null);
        setCouponError(data?.message || 'Invalid coupon');
        toast.error(data?.message || 'Invalid coupon');
        return;
      }
      const appliedCode = (data?.code || couponCode).trim().toUpperCase();
      const specialCouponCode = getNormalizedSpecialGroupCouponCode(appliedCode);
      const normalizedCouponData = specialCouponCode
        ? {
            ...data,
            code: specialCouponCode,
            discountPercentage: 10,
            discountAmount: getSpecialGroupDiscountAmount(),
          }
        : appliedCode === "GROUP10"
          ? {
              ...data,
              discountAmount: Math.round((subtotalAmount * (data.discountPercentage ?? 10)) / 100),
            }
          : data;

      setAppliedCoupon(normalizedCouponData);
      const discountText = normalizedCouponData.discountPercentage !== undefined
        ? `${normalizedCouponData.discountPercentage}% off`
        : normalizedCouponData.discountPrice !== undefined
          ? `₹${normalizedCouponData.discountPrice} off`
          : 'discount applied';
      toast.success(`Coupon ${normalizedCouponData.code} applied: ${discountText}`);
    } catch (e) {
      setCouponError('Failed to apply coupon');
      toast.error('Failed to apply coupon');
    } finally {
      setCouponApplying(false);
    }
  };

  const handleProceed = () => {
    if (isVenueOnlyNuscMatch) {
      toast.error(isNuscVenueOnlyMatchday()
        ? "Online ticket sales are closed for this match. Tickets will be available at the venue today."
        : "Online ticket sales for this match have closed.");
      return;
    }
    if (selectedTickets.size === 0) {
      toast.error(isFreeEvent ? "Please confirm your RSVP" : "Please select at least one ticket");
      return;
    }
    if (event?.allowMultipleDates && !selectedVisitDates.length) {
      toast.error("Choose at least one visit date.");
      return;
    }
    if (hornbillFeeSplit && !hornbillDateOptions.includes(selectedHornbillDate)) {
      toast.error("Please choose the date you want to attend.");
      return;
    }
    if (isNuscHomeMatchEvent && !hasRequiredGeneralZones) {
      toast.error("Select an available seating zone for your General Pass before continuing");
      return;
    }

    const analyticsPayload = getAnalyticsEventPayload();
    const checkoutKey = `${eventId}:${payableAmount}:${totalTicketQuantity}`;
    if (analyticsPayload && checkoutStartedKeyRef.current !== checkoutKey) {
      checkoutStartedKeyRef.current = checkoutKey;
      trackCheckoutStarted({
        ...analyticsPayload,
        amount: payableAmount,
      });
    }

    setCurrentStep(3);
  };

  const handleBooking = async () => {
    if (isVenueOnlyNuscMatch) {
      const message = isNuscVenueOnlyMatchday()
        ? "Online ticket sales are closed for this match. Tickets will be available at the venue today."
        : "Online ticket sales for this match have closed.";
      setBookingError(message);
      toast.error(message);
      return;
    }
    setBookingError(null);
    if (isBookingClosed) {
      const msg = "Bookings are closed for this event.";
      setBookingError(msg);
      toast.error(msg);
      return;
    }
    if (!isFormComplete) {
      toast.error((isHFEvent || isHMFEvent) && !selectedHornbillDate
        ? "Please select your festival date before booking"
        : "Please select your visitor type and origin before booking");
      return;
    }
    if (selectedTickets.size === 0) {
      toast.error(isFreeEvent ? "Please confirm your RSVP" : "Please select at least one ticket type");
      return;
    }
    if (hornbillFeeSplit && !hornbillDateOptions.includes(selectedHornbillDate)) {
      toast.error("Please choose the date you want to attend.");
      return;
    }
    if (isNuscHomeMatchEvent && !hasRequiredGeneralZones) {
      toast.error("Select an available seating zone for your General Pass before checkout");
      return;
    }
    if (!acceptedTerms) {
      toast.error("Please accept the terms and conditions");
      return;
    }

    const couponValidationError = getGroup10ValidationError(appliedCoupon?.code);
    if (couponValidationError) {
      setAppliedCoupon(null);
      setCouponError(couponValidationError);
      toast.error(couponValidationError);
      return;
    }
    if (!event || !event._id || !user) {
      toast.error("Event information is missing");
      return;
    }

    const token = localStorage.getItem("token");
    if (!token) {
      toast.error("Please log in to book tickets");
      router.push(`/auth?redirect=/events/${eventId}/checkout`);
      return;
    }

    // Check ticket limit for special events
    if (isSpecial) {
      setIsBooking(true);
      try {
        const res = await fetch(`${process.env.NEXT_PUBLIC_API_URL}/api/bookings/my-bookings`, {
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
          },
        });

        if (res.ok) {
          const bookingsData = await res.json();
          const allBookings: any[] = bookingsData.bookings || bookingsData.data || [];
          const eventBookings = allBookings.filter((b: any) => {
            const ev = b.event || b.eventSnapshot || null;
            const evId = typeof ev === 'string' ? ev : ev?._id;
            const sameEvent = String(evId) === String(event._id);
            const isConfirmed = b?.status === 'confirmed' || b?.paymentStatus === 'completed';
            const notAnnie = b?.bookingType !== 'annie-musical';
            return sameEvent && isConfirmed && notAnnie;
          });

          const existingTicketCount = eventBookings.reduce((total: number, b: any) => {
            return total + (b.quantity || 0);
          }, 0);

          const newTicketCount = Array.from(selectedTickets.values()).reduce((sum, item) => {
            return sum + item.quantity;
          }, 0);

          if (existingTicketCount + newTicketCount > 10) {
            setIsBooking(false);
            const msg = `You can't buy more than 10 tickets from 1 ID. You already have ${existingTicketCount} tickets for this event.`;
            setBookingError(msg);
            toast.error(msg);
            return;
          }
        }
      } catch (error) {
        console.error("Error checking existing bookings:", error);
        setIsBooking(false);
        toast.error("Unable to verify existing bookings. Please try again.");
        return;
      }
      setIsBooking(false);
    }

    setIsBooking(true);

    try {
      const totalAmount = payableAmount;

      // Handle free/zero-price bookings
      if (totalAmount <= 0) {
        setIsProcessingPayment(true);
        const apiBase = process.env.NEXT_PUBLIC_API_URL || "http://localhost:5000";
        const createdBookingIds: string[] = [];
        for (const { ticket, quantity } of Array.from(selectedTickets.values())) {
          for (let i = 0; i < quantity; i++) {
            const resp = await fetch(`${apiBase}/api/bookings`, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${token}`,
              },
              body: JSON.stringify({
                event: event._id,
                user: (user as any)?._id || 'self',
                quantity: 1,
                price: 0,
                ticketType: ticket.name,
                ...(isHornbillTicket && { country: selectedCountry, state: selectedState, visitorType }),
                ...((isHFEvent || isHMFEvent) && { selectedDate: selectedHornbillDate }),
              }),
            });
            const data = await resp.json();
            if (!resp.ok) {
              throw new Error(data?.message || 'Failed to create zero-price booking');
            }
            const bid = data?.booking?.id || data?.booking?._id;
            if (bid) createdBookingIds.push(bid);
          }
        }

        if (createdBookingIds.length > 0) {
          toast.success('Booking confirmed!');
          localStorage.setItem('lastBookingId', createdBookingIds[0]);
          trackPurchase({
            transaction_id: createdBookingIds[0],
            value: 0,
            currency: "INR",
            items: Array.from(selectedTickets.values()).map((item) => ({
              item_id: item.ticket._id,
              item_name: item.ticket.name,
              quantity: item.quantity,
              price: item.ticket.price,
            })),
          });
          router.push(`/events/${event._id}/bookings`);
          return;
        } else {
          throw new Error('No booking was created');
        }
      }

// ...
      const nuscTicketSelection = isNuscHomeMatchEvent
        ? Array.from(selectedTickets.values())
          .map(({ ticket, quantity }) => `${ticket.name}:${quantity}:${ticket.price}:${selectedGeneralZones[ticket._id] || ''}`)
          .sort()
          .join("|")
        : "";
      const nuscCheckoutScope = isNuscHomeMatchEvent
        ? `match:${String((user as any)?._id || "signed-in")}:${event._id}:${nuscTicketSelection}`
        : null;
      const nuscCheckoutRequestId = nuscCheckoutScope
        ? getNuscCheckoutRequestId(nuscCheckoutScope)
        : null;

      // Create Razorpay order
      const orderResponse = await fetch(
        `${process.env.NEXT_PUBLIC_API_URL || "http://localhost:5000"}${isNuscHomeMatchEvent ? "/api/nusc-home-matches/checkout/create-order" : "/api/payments/create-order"}`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            ...(nuscCheckoutRequestId ? { checkoutRequestId: nuscCheckoutRequestId } : {}),
            amount: totalAmount,
            currency: "INR",
            receipt: `receipt_event_${event._id}`,
            bookingDetails: {
              event: event,
              user: user,
              ...((isHFEvent || isHMFEvent) && { selectedDate: selectedHornbillDate }),
              tickets: Array.from(selectedTickets.values()).flatMap(item =>
                (event.allowMultipleDates ? selectedVisitDates : [undefined]).map(selectedDate => ({
                  ticketType: item.ticket.name,
                  ticketTypeId: item.ticket._id,
                  quantity: item.quantity,
                  price: item.ticket.price,
                  ...(selectedDate && { selectedDate }),
                  ...(item.ticket.name === NUSC_PASS_TICKET_TYPE_NAMES["general-single"] && { zone: selectedGeneralZones[item.ticket._id] }),
                }))
              ),
              ...(isHornbillTicket && {
                country: selectedCountry,
                state: selectedState,
                visitorType,
              }),
            },
            ...(!isNuscHomeMatchEvent && appliedCoupon ? { coupon: { code: appliedCoupon.code } } : {}),
          }),
        }
      );

      const orderResponseText = await orderResponse.text();
      let orderData: any;
      try {
        orderData = orderResponseText ? JSON.parse(orderResponseText) : {};
      } catch {
        throw new Error(orderResponse.ok
          ? "The payment service returned an invalid response. Please try again."
          : (orderResponseText || "Failed to create payment order"));
      }
      if (orderResponse.ok && isNuscHomeMatchEvent && orderData.alreadyCompleted) {
        if (nuscCheckoutScope && nuscCheckoutRequestId) {
          clearNuscCheckoutRequestId(nuscCheckoutScope, nuscCheckoutRequestId);
        }
        toast.success("This NUSC payment is already confirmed. Opening your ticket.", {
          description: TICKET_SUCCESS_SUPPORT_MESSAGE,
          duration: 10000,
        });
        router.push(`/events/${eventId}/bookings`);
        return;
      }
      if (!orderResponse.ok) {
        throw new Error(orderData.message || "Failed to create payment order");
      }
      if (!orderData.id) throw new Error("The payment service did not return a checkout order. Please try again.");

      const verifyEventPayment = async (response: RazorpayResponse) => {
        setIsProcessingPayment(true);
        if (!isNuscHomeMatchEvent) {
          setPaymentPending(true);
          localStorage.setItem(pendingTicketOrderStorageKey, response.razorpay_order_id);
        }
        try {
          const verificationResponse = await fetch(
            `${process.env.NEXT_PUBLIC_API_URL || "http://localhost:5000"}${isNuscHomeMatchEvent ? "/api/nusc-home-matches/checkout/verify-payment" : "/api/payments/verify-payment"}`,
            {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${token}`,
              },
              body: JSON.stringify({
                razorpay_payment_id: response.razorpay_payment_id,
                razorpay_order_id: response.razorpay_order_id,
                razorpay_signature: response.razorpay_signature,
                bookingDetails: {
                  event: event,
                  user: user,
                  ...((isHFEvent || isHMFEvent) && { selectedDate: selectedHornbillDate }),
                  tickets: Array.from(selectedTickets.values()).flatMap(item =>
                    (event.allowMultipleDates ? selectedVisitDates : [undefined]).map(selectedDate => ({
                      ticketType: item.ticket.name, ticketTypeId: item.ticket._id,
                      quantity: item.quantity, price: item.ticket.price,
                      ...(selectedDate && { selectedDate }),
                      ...(item.ticket.name === NUSC_PASS_TICKET_TYPE_NAMES["general-single"] && { zone: selectedGeneralZones[item.ticket._id] }),
                    }))
                  ),
                  ...(isHornbillTicket && {
                    country: selectedCountry,
                    state: selectedState,
                    visitorType,
                  }),
                ...(!isNuscHomeMatchEvent && appliedCoupon ? {
                    coupon: {
                      code: appliedCoupon.code,
                      ticketCategory: appliedCoupon.ticketCategory,
                      discountPercentage: appliedCoupon.discountPercentage,
                      discountPrice: appliedCoupon.discountPrice,
                      discountAmount: appliedCoupon.discountAmount,
                    }
                  } : {}),
                },
              }),
            }
          );

          let verificationData = await verificationResponse.json();
          if (!isNuscHomeMatchEvent && verificationData.pending) {
            for (let attempt = 0; attempt < 20; attempt += 1) {
              await new Promise((resolve) => setTimeout(resolve, 3000));
              const statusResponse = await fetch(
                `${process.env.NEXT_PUBLIC_API_URL || "http://localhost:5000"}/api/payments/status/${encodeURIComponent(response.razorpay_order_id)}`,
                { headers: { Authorization: `Bearer ${token}` } }
              );
              const status = await statusResponse.json();
              if (statusResponse.ok && status.success) {
                verificationData = status;
                break;
              }
            }
          }

          if (!isNuscHomeMatchEvent && verificationData.pending) {
            setIsBooking(false);
            localStorage.setItem(pendingTicketOrderStorageKey, response.razorpay_order_id);
            toast.info(PAYMENT_RECEIVED_PENDING_MESSAGE, { duration: 12000 });
            return;
          }

          if (verificationData.success && (verificationResponse.ok || verificationData.status === "completed")) {
            if (!isNuscHomeMatchEvent) {
              localStorage.removeItem(pendingTicketOrderStorageKey);
              setPaymentPending(false);
            }
            if (nuscCheckoutScope && nuscCheckoutRequestId) {
              clearNuscCheckoutRequestId(nuscCheckoutScope, nuscCheckoutRequestId);
            }
            if (!event.slug?.startsWith("nusc-home-match-")) {
              toast.success("Booking confirmed!", {
                description: TICKET_SUCCESS_SUPPORT_MESSAGE,
                duration: 10000,
              });
            }
            localStorage.setItem('lastBookingId', verificationData.booking._id);
            const analyticsPayload = getAnalyticsEventPayload();
            const currency = orderData.currency || "INR";

            if (analyticsPayload) {
              trackPaymentSuccess({
                ...analyticsPayload,
                amount: totalAmount,
                currency,
              });
            }

            trackPurchase({
              transaction_id: verificationData.booking?._id || response.razorpay_payment_id,
              value: totalAmount,
              currency,
              items: Array.from(selectedTickets.values()).map((item) => ({
                item_id: item.ticket._id,
                item_name: item.ticket.name,
                quantity: item.quantity,
                price: item.ticket.price,
              })),
            });
            setIsProcessingPayment(false);
            if (event.slug?.startsWith("nusc-home-match-")) {
              const params = new URLSearchParams(window.location.search);
              const selectedDates = normalizeNuscMatchDates((params.get("nuscDates") || "").split(","));
              const currentDate = getNuscMatchDateFromSlug(event.slug);
              const remainingDates = selectedDates.filter((date) => date !== currentDate);
              const passId = params.get("nuscPass");
              const previousCompletedCount = Number.parseInt(params.get("nuscCompletedCount") || "0", 10);
              const completedCount = Number.isInteger(previousCompletedCount) && previousCompletedCount > 0
                ? previousCompletedCount + 1
                : 1;

              if (remainingDates.length > 0 && passId && currentDate) {
                toast.success("Match booked. Continue with the remaining fixture checkout.", {
                  description: TICKET_SUCCESS_SUPPORT_MESSAGE,
                  duration: 10000,
                });
                const continuation = new URLSearchParams({
                  continueDates: remainingDates.join(","),
                  nuscPass: passId,
                  nuscCompletedCount: String(completedCount),
                  nuscCompletedDate: currentDate,
                });
                router.push(`/nusc-home-matches?${continuation.toString()}#nusc-match-checkout-options`);
                return;
              }

              if (selectedDates.length > 1 || previousCompletedCount > 0) {
                toast.success("All selected NUSC match checkouts are complete.", {
                  description: TICKET_SUCCESS_SUPPORT_MESSAGE,
                  duration: 10000,
                });
              } else {
                toast.success("Booking confirmed!", {
                  description: TICKET_SUCCESS_SUPPORT_MESSAGE,
                  duration: 10000,
                });
              }
            }
            router.push(`/events/${eventId}/bookings`);
          } else {
            if (!isNuscHomeMatchEvent) {
              setPaymentPending(true);
              localStorage.setItem(pendingTicketOrderStorageKey, response.razorpay_order_id);
              toast.info(PAYMENT_RECEIVED_PENDING_MESSAGE, { duration: 12000 });
            } else {
              const analyticsPayload = getAnalyticsEventPayload();
              if (analyticsPayload) {
                trackPaymentFailed(analyticsPayload);
              }
              toast.error(verificationData.message || "Payment verification failed", {
                description: TICKET_CONFIRMATION_SUPPORT_MESSAGE,
                duration: 12000,
              });
            }
          }
        } catch (error) {
          console.error("Error in payment handler:", error);
          if (!isNuscHomeMatchEvent) {
            setPaymentPending(true);
            setIsBooking(false);
            localStorage.setItem(pendingTicketOrderStorageKey, response.razorpay_order_id);
            toast.info(PAYMENT_RECEIVED_PENDING_MESSAGE, { duration: 12000 });
          } else {
            const analyticsPayload = getAnalyticsEventPayload();
            if (analyticsPayload) {
              trackPaymentFailed(analyticsPayload);
            }
            toast.error("An error occurred while processing your payment. Please contact support.");
          }
        } finally {
          setIsProcessingPayment(false);
          setRazorpayCheckoutActive(false);
        }
      };

      // Open Razorpay Checkout
      const options = {
        key: process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID,
        amount: orderData.amount,
        currency: orderData.currency,
        name: "Ahibi",
        description: `Booking for ${event.title}`,
        image: "/logo.png",
        order_id: orderData.id,
        handler(response: RazorpayResponse) {
          runAfterRazorpay(() => verifyEventPayment(response));
        },
        prefill: {
          name: user.name,
          email: user.email,
          contact: user.phone,
        },
        theme: {
          color: "#000000",
        },
        modal: {
          ondismiss() {
            setRazorpayCheckoutActive(false);
          },
        },
      };

      setRazorpayCheckoutActive(true);
      const rzp = new (window as any).Razorpay(options);
      rzp.on("payment.failed", () => {
        setRazorpayCheckoutActive(false);
        const analyticsPayload = getAnalyticsEventPayload();
        if (analyticsPayload) {
          trackPaymentFailed(analyticsPayload);
        }
      });
      rzp.open();

    } catch (error) {
      console.error("Booking error:", error);
      const analyticsPayload = getAnalyticsEventPayload();
      if (analyticsPayload) {
        trackPaymentFailed(analyticsPayload);
      }
      const errorMessage = error instanceof Error ? error.message : "Failed to book ticket";
      toast.error(errorMessage);
    } finally {
      setIsBooking(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-white flex items-center justify-center">
        <div className="flex flex-col items-center gap-4">
          <Loader2 className="w-12 h-12 animate-spin text-gray-400" />
          <p className="text-sm text-gray-600">Loading...</p>
        </div>
      </div>
    );
  }

  if (!event) {
    return null;
  }

  const totalTicketsSelected = Array.from(selectedTickets.values()).reduce((sum, item) => sum + item.quantity, 0);
  const handleBackToTicketOptions = () => {
    if (isNuscHomeMatchEvent) {
      const matchDate = getNuscMatchDateFromSlug(event.slug);
      if (matchDate) {
        const checkoutParams = new URLSearchParams(window.location.search);
        const selectedDates = normalizeNuscMatchDates((checkoutParams.get("nuscDates") || matchDate).split(","));
        const requestedPass = checkoutParams.get("nuscPass");
        const passId = requestedPass && Object.prototype.hasOwnProperty.call(NUSC_PASS_TICKET_TYPE_NAMES, requestedPass)
          ? requestedPass
          : "general-single";
        router.push(getNuscMatchPassSelectionUrl(
          selectedDates.length ? selectedDates : [matchDate],
          passId,
          {
            completedCount: checkoutParams.get("nuscCompletedCount"),
            completedDate: checkoutParams.get("nuscCompletedDate"),
          }
        ));
        return;
      }
    }
    router.push(`/events/${eventId}`);
  };

  return (
    <div className="min-h-screen flex flex-col bg-white">
      <Navbar />
      <Script src="https://checkout.razorpay.com/v1/checkout.js" />

      <div className="flex-1">
        {/* Header */}
        <div className="border-b border-gray-200 bg-white">
          <div className="max-w-full mx-auto px-4 py-4 sm:max-w-4xl">
            <button
              onClick={handleBackToTicketOptions}
              className="flex items-center gap-2 text-gray-600 hover:text-black transition-colors mb-4"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>

            <h1 className="text-xl font-bold text-gray-900 mb-2">{event.title}</h1>
            <div className="text-sm text-gray-600">
              <p>{isHornbillDayFestival || isHornbillMusicFestival ? "The Naga Heritage Village, Kohima" : `${event.location.address}: ${event.location.city}`}</p>
              <p>{isHornbillDayFestival
                ? "December 1–10, 2026"
                : isHornbillMusicFestival
                  ? "December 2–10, 2026"
                  : new Date(event.startDate).toLocaleDateString('en-US', {
                weekday: 'short',
                day: '2-digit',
                month: 'short',
                hour: '2-digit',
                minute: '2-digit',
                hour12: true
              })}</p>
            </div>
            {(isVenueOnlyNuscMatch || event.ticketTypes.some((ticket) => ticket.venueSalesOnly)) && (
              <div role="status" aria-live="polite" className="mt-4 rounded-xl border border-[#e8a8af] bg-[#fff1f2] p-4 text-[#70212a]">
                <p className="font-bold">Online ticket sales for this match are closed.</p>
                <p className="mt-1 text-sm leading-5">{isNuscVenueOnlyMatchday() ? "Tickets will be available at the venue today." : "Online sales for this match have closed."}</p>
              </div>
            )}
          </div>
        </div>

        {/* Progress Steps */}
        <div className="border-b border-gray-200 bg-gray-50">
          <div className="max-w-full mx-auto px-4 py-6 sm:max-w-4xl">
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between space-y-4 sm:space-y-0">
              {[
                { num: 1, label: "Ticket" },
                { num: 2, label: "Ticket Mode" },
                { num: 3, label: "Review & Proceed to Pay" }
              ].map((step, idx) => (
                <div key={step.num} className="flex items-center flex-1 w-full sm:w-auto">
                  <div className="flex items-center gap-3">
                    <div className={`w-8 h-8 rounded-full flex items-center justify-center text-sm font-semibold ${currentStep >= step.num
                      ? 'bg-black text-white'
                      : 'bg-gray-200 text-gray-500'
                      }`}>
                      {currentStep > step.num ? <Check className="w-4 h-4" /> : step.num}
                    </div>
                    <span className={`text-sm font-medium whitespace-nowrap ${currentStep >= step.num ? 'text-gray-900' : 'text-gray-500'
                      }`}>
                      {step.label}
                    </span>
                  </div>
                  {idx < 2 && (
                    <div className={`h-px flex-1 mx-4 hidden sm:block ${currentStep > step.num ? 'bg-black' : 'bg-gray-300'
                      }`} />
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Main Content */}
        <div className={`max-w-full mx-auto px-4 py-8 sm:max-w-4xl ${isNuscHomeMatchEvent ? "pb-40 lg:pb-8" : ""}`}>
          {currentStep === 1 && (
            <>
              {/* Hornbill visitor origin */}
              {(isHFEvent || isHMFEvent) && (
                <div className="mb-8 rounded-lg bg-gray-50 p-6">
                  <h3 className="mb-4 text-lg font-bold text-gray-900">Visitor Information</h3>
                  <div className="mb-4">
                    <label className="mb-2 block text-sm font-medium text-gray-700">Visitor type *</label>
                    <Select value={visitorType} onValueChange={(value) => {
                      setVisitorType(value);
                      setSelectedCountry(value === 'Local' || value === 'Domestic' ? 'India' : '');
                      setSelectedState(value === 'Local' ? 'Nagaland' : '');
                    }}>
                      <SelectTrigger className="w-full"><SelectValue placeholder="Select Local, Domestic, or International" /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="Local">Local (Nagaland)</SelectItem>
                        <SelectItem value="Domestic">Domestic (India)</SelectItem>
                        <SelectItem value="International">International</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  {visitorType === 'Local' && <p className="rounded-md border bg-white p-3 text-sm text-gray-700">Origin: Nagaland, India</p>}
                  {visitorType === 'Domestic' && (
                    <div>
                      <label className="mb-2 block text-sm font-medium text-gray-700">State or union territory *</label>
                      <Select value={selectedState} onValueChange={setSelectedState}>
                        <SelectTrigger className="w-full"><SelectValue placeholder="Select your state" /></SelectTrigger>
                        <SelectContent>{sortedStates.map((item) => <SelectItem key={item} value={item}>{item}</SelectItem>)}</SelectContent>
                      </Select>
                    </div>
                  )}
                  {visitorType === 'International' && (
                    <div>
                      <label className="mb-2 block text-sm font-medium text-gray-700">Country *</label>
                      <Select value={selectedCountry} onValueChange={setSelectedCountry}>
                        <SelectTrigger className="w-full"><SelectValue placeholder="Select your country" /></SelectTrigger>
                        <SelectContent>{sortedCountries.filter((item) => item !== 'India').map((item) => <SelectItem key={item} value={item}>{item}</SelectItem>)}</SelectContent>
                      </Select>
                    </div>
                  )}
                </div>
              )}

              {/* Ticket Selection */}
              <div className="mb-8">
                <h2 className="text-lg font-bold text-gray-900 mb-2">{isFreeEvent ? 'Confirm RSVP' : 'Select Tickets'}</h2>
                <p className="text-sm text-gray-600 mb-6">{isFreeEvent ? 'Confirm your attendance for this free event' : 'You can add up to 10 tickets only'}</p>

                {event.allowMultipleDates && (
                  <fieldset className="mb-6 rounded-2xl border border-emerald-200 bg-emerald-50 p-4">
                    <legend className="px-2 font-bold text-emerald-950">Choose visit dates</legend>
                    <p className="mb-3 text-sm text-emerald-900">Select one or more days. Ticket quantity applies to each selected day.</p>
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                      {(event.activeDates || []).map(value => value.slice(0, 10)).filter(date => date >= new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date())).map(date => (
                        <button key={date} type="button" aria-pressed={selectedVisitDates.includes(date)}
                          onClick={() => setSelectedVisitDates(prev => prev.includes(date) ? prev.filter(d => d !== date) : [...prev, date].sort())}
                          className={`rounded-xl border px-3 py-3 text-sm font-semibold ${selectedVisitDates.includes(date) ? "border-emerald-800 bg-emerald-800 text-white" : "border-emerald-200 bg-white text-emerald-950"}`}>
                          {new Date(date + "T12:00:00Z").toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "Asia/Kolkata" })}
                        </button>
                      ))}
                    </div>
                  </fieldset>
                )}
                {hornbillFeeSplit && (
                  <div className="mb-5 rounded-2xl border border-amber-200 bg-amber-50 p-4 sm:p-5">
                    <label htmlFor="hornbill-attendance-date" className="mb-2 block text-sm font-semibold text-gray-900">
                      Choose your visit date <span className="text-red-600">*</span>
                    </label>
                    <p className="mb-3 text-sm text-gray-600">
                      Your ticket will be valid only for the date you select.
                    </p>
                    <select
                      id="hornbill-attendance-date"
                      value={selectedHornbillDate}
                      onChange={(event) => setSelectedHornbillDate(event.target.value)}
                      required
                      className="w-full rounded-xl border border-gray-300 bg-white px-4 py-3 text-base text-gray-900 outline-none focus:border-red-600 focus:ring-2 focus:ring-red-100"
                    >
                      <option value="">Select a date</option>
                      {hornbillDateOptions.map((date) => (
                        <option key={date} value={date}>
                          {new Date(`${date}T12:00:00`).toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div className="space-y-4">
                  {event.ticketTypes && event.ticketTypes.length > 0 ? (
                    event.ticketTypes.map((ticket) => {
                      const isNuscPaused = isNuscCategoryPaused(ticket.name);
                      const isSoldOut = isVenueOnlyNuscMatch || ticket.venueSalesOnly || isNuscPaused || (!ticket.unlimited && ticket.quantity <= ticket.sold);
                      const selectedItem = selectedTickets.get(ticket._id);
                      const quantity = selectedItem?.quantity || 0;
                      const isExpanded = expandedTickets.has(ticket._id);
                      const availabilityPercentage = ticket.unlimited ? 100 : Math.max(0, Math.min(100, ((ticket.quantity - ticket.sold) / ticket.quantity) * 100));
                      const isFastFilling = availabilityPercentage <= 30 && !isSoldOut;

                      return (
                        <div
                          key={ticket._id}
                          id={isNuscHomeMatchEvent ? `nusc-ticket-${ticket._id}` : undefined}
                          className={`rounded-lg overflow-hidden border-2 transition-colors ${
                            quantity > 0
                              ? "border-red-600 bg-red-50/40 shadow-sm ring-1 ring-red-600/10"
                              : "border-gray-200 bg-white"
                          }`}
                        >
                          <div className="p-5">
                            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center mb-3 space-y-2 sm:space-y-0">
                              <div className="flex-1">
                                <div className="flex flex-wrap items-center gap-2">
                                  <h3 className="text-base font-bold text-gray-900">{ticket.name}</h3>
                                  {quantity > 0 && (
                                    <span className="rounded-full bg-red-600 px-2 py-0.5 text-xs font-semibold text-white">
                                      Selected
                                    </span>
                                  )}
                                </div>
                                {quantity > 0 && (
                                  <p className="text-xs text-gray-600 mt-1">{quantity} ticket{quantity > 1 ? 's' : ''} added</p>
                                )}
                                <p className="mt-2 text-s text-gray-600">
                                  {isAdmitEvent ? "Admit" : "Capacity"}: {ticket.capacity} {ticket.capacity === 1 ? "person" : "people"}
                                </p>
                                {ticket.unlimited ? (
                                  <p className="mt-1 text-xs font-medium text-emerald-700">Unlimited availability</p>
                                ) : isAdmitEvent && (
                                  <p className="mt-1 text-xs font-medium text-gray-500">
                                    {Math.max(0, ticket.quantity - ticket.sold)} ticket{Math.max(0, ticket.quantity - ticket.sold) === 1 ? "" : "s"} remaining
                                  </p>
                                )}
                              </div>
                              <div className="text-left sm:text-right">
                                <p className="text-lg font-bold text-gray-900">
                                  {ticket.price === 0
                                    ? 'FREE'
                                    : isNuscHomeMatchEvent
                                      ? `Ticket price: ₹${(typeof ticket.basePrice === "number" ? ticket.basePrice : ticket.price).toLocaleString()}${ticket.name === NUSC_PASS_TICKET_TYPE_NAMES["suite-single"] ? " / Person" : " / Match"}`
                                      : `₹${ticket.price.toLocaleString()}`}
                                </p>
                                {isFastFilling && (
                                  <p className="text-xs text-orange-600 font-medium">Fast Filling</p>
                                )}
                              </div>
                            </div>

                            {isExpanded && (
                              <div className="mb-4 text-sm text-gray-700">
                                <p className="mb-2">
                                  {isHMFEvent && hornbillFeeSplit
                                    ? `₹${hornbillFeeSplit.ticketFee} ticket fee + ₹${hornbillFeeSplit.sustainability} Festival Sustainability Fund. Total ₹${hornbillFeeSplit.total} per person. One entry.`
                                    : ticket.description}
                                </p>
                                {ticket.benefits && ticket.benefits.length > 0 && (
                                  <ul className="space-y-1">
                                    {ticket.benefits.map((benefit, i) => (
                                      <li key={i} className="flex items-start gap-2">
                                        <span className="text-green-600">•</span>
                                        <span>{benefit}</span>
                                      </li>
                                    ))}
                                  </ul>
                                )}

                              </div>
                            )}

                            {isNuscHomeMatchEvent && quantity > 0 && ticket.name === NUSC_PASS_TICKET_TYPE_NAMES["general-single"] && (
                              <div className="mb-4 rounded-lg border border-[#d8e2d8] bg-[#f7faf6] p-4">
                                <label htmlFor={`nusc-zone-${ticket._id}`} className="block text-sm font-semibold text-gray-900">
                                  General seating zone <span className="text-red-600">*</span>
                                </label>
                                <select
                                  id={`nusc-zone-${ticket._id}`}
                                  value={selectedGeneralZones[ticket._id] || ""}
                                  onChange={(e) => setSelectedGeneralZones((prev) => ({ ...prev, [ticket._id]: e.target.value }))}
                                  className="mt-2 min-h-11 w-full rounded-lg border border-gray-300 bg-white px-3 text-sm"
                                  aria-describedby={`nusc-zone-help-${ticket._id}`}
                                >
                                  <option value="">Choose a zone</option>
                                  {(ticket.zones || []).map((zone) => (
                                    <option key={zone.name} value={zone.name} disabled={zone.available < quantity}>
                                      {zone.name} · {zone.available} of {zone.capacity} seats available
                                    </option>
                                  ))}
                                </select>
                                <p id={`nusc-zone-help-${ticket._id}`} className="mt-2 text-xs leading-5 text-gray-600">
                                  {ticket.zones?.length
                                    ? `All ${quantity} General Pass${quantity === 1 ? "" : "es"} in this checkout will be assigned to the selected zone.`
                                    : "Zone availability is unavailable. Refresh the page before continuing."}
                                </p>
                                <figure className="mt-4">
                                  <figcaption className="mb-2 text-sm font-semibold text-gray-900">Stadium seating map</figcaption>
                                  <button
                                    type="button"
                                    onClick={() => setIsSeatingMapOpen(true)}
                                    aria-label="Enlarge the stadium seating map"
                                    className="block w-full max-w-4xl overflow-hidden rounded-lg border border-gray-200 bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
                                  >
                                    <Image
                                      src="/images/site-map.webp"
                                      alt="Map showing General seating zones G-1 through G-5, Premium seating, United Suite, and stadium gates"
                                      width={1600}
                                      height={900}
                                      sizes="(max-width: 768px) calc(100vw - 72px), 896px"
                                      className="h-auto w-full"
                                    />
                                  </button>
                                  <p className="mt-1 text-xs text-gray-500">Tap the map to enlarge.</p>
                                </figure>
                              </div>
                            )}

                            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between space-y-3 sm:space-y-0">
                              <button
                                onClick={() => toggleTicketExpansion(ticket._id)}
                                className="flex items-center gap-1 text-sm text-red-600 font-medium hover:underline"
                              >
                                Know {isExpanded ? 'less' : 'more'}
                                {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                              </button>

                              <div className="flex flex-row sm:flex-row items-center gap-3 w-full sm:w-auto">
                                {quantity > 0 && (
                                  <>
                                    <button
                                      onClick={() => handleRemoveTicket(ticket._id)}
                                      className="px-4 py-2 text-sm font-medium text-gray-700 border border-gray-300 rounded hover:bg-gray-50"
                                    >
                                      Remove
                                    </button>
                                    <span className="px-4 py-2 text-sm font-bold bg-gray-100 rounded">
                                      {quantity}
                                    </span>
                                  </>
                                )}
                                <button
                                  onClick={() => handleAddTicket(ticket)}
                                  disabled={isSoldOut || (isFreeEvent && ticket.price === 0 && selectedTickets.has(ticket._id)) || (!isFreeEvent && totalTicketsSelected >= 10)}
                                  className="px-6 py-2 text-sm font-medium text-red-600 border border-red-600 rounded hover:bg-red-50 disabled:opacity-50 disabled:cursor-not-allowed"
                                >
                                  {isVenueOnlyNuscMatch || ticket.venueSalesOnly ? 'Tickets at venue' : isSoldOut ? 'Sold Out' : (isFreeEvent && ticket.price === 0 && selectedTickets.has(ticket._id)) ? 'RSVP Confirmed' : (isFreeEvent && ticket.price === 0) ? 'RSVP Now' : 'Add'}
                                </button>
                              </div>
                            </div>
                          </div>
                        </div>
                      );
                    })
                  ) : (
                    <div className="text-center py-12 text-gray-500">
                      <p>No tickets available</p>
                    </div>
                  )}
                </div>
              </div>

              {/* Proceed Button */}
              <button
                onClick={handleProceed}
                disabled={isVenueOnlyNuscMatch || selectedTickets.size === 0 || (isNuscHomeMatchEvent && (!hasRequiredGeneralZones || hasPausedNuscSelection || !nuscPauseStateReady))}
                className={`${isNuscHomeMatchEvent ? "hidden lg:block" : ""}
    w-full
    py-3 sm:py-4
    bg-red-600
    text-white
    font-semibold
    text-base sm:text-lg
    rounded-xl
    shadow-lg
    hover:bg-red-700
    active:scale-[0.98]
    transition-all duration-200 ease-in-out
    disabled:opacity-50
    disabled:cursor-not-allowed
    disabled:shadow-none
  `}
              >
                {isFreeEvent ? "Proceed to Confirm RSVP" : "Proceed"}
              </button>

            </>
          )}

          {currentStep === 3 && (
            <div ref={reviewStepRef} className="mb-10 scroll-mt-36">

              {/* Heading */}
              <h2 className="text-xl font-semibold text-gray-900 mb-6">
                {isFreeEvent ? "Review & Confirm RSVP" : "Review & Proceed to Pay"}
              </h2>

              {/* Order Summary Card */}
              <div className="bg-white rounded-2xl shadow-sm border border-gray-200 p-6 mb-8">

                {/* Selected Tickets */}
                <div className="space-y-5">
                  {Array.from(selectedTickets.values()).map((item) => {
                    const nuscPassId = Object.keys(NUSC_PASS_TICKET_TYPE_NAMES).find(
                      (id) => NUSC_PASS_TICKET_TYPE_NAMES[id] === item.ticket.name,
                    );
                    const seatingZone = isNuscHomeMatchEvent && nuscPassId === "general-single"
                      ? selectedGeneralZones[item.ticket._id]
                      : undefined;
                    const nuscPassLabel = isNuscHomeMatchEvent
                      ? nuscPassId?.endsWith("-season")
                        ? item.ticket.name
                        : `${item.ticket.name} · Single Match`
                      : item.ticket.name;
                    const nuscQuantityLabel = nuscPassId === "suite-box-single" || nuscPassId === "suite-single-match"
                      ? `${item.quantity} ${item.quantity === 1 ? "box" : "boxes"}`
                      : nuscPassId === "suite-single"
                        ? `${item.quantity} ${item.quantity === 1 ? "person" : "people"}`
                        : nuscPassId?.endsWith("-season")
                          ? `${item.quantity} ${item.quantity === 1 ? "season pass" : "season passes"}`
                          : `${item.quantity} ${item.quantity === 1 ? "ticket" : "tickets"}`;

                    return (
                      <div
                        key={item.ticket._id}
                        className="flex justify-between items-start gap-4"
                      >
                        <div className="min-w-0">
                          <p className="font-medium text-gray-900">
                            {nuscPassLabel}
                          </p>
                          <p className="text-sm text-gray-500">
                            {isNuscHomeMatchEvent
                              ? `${nuscQuantityLabel}${seatingZone ? ` · Seating Zone ${seatingZone}` : ""}`
                              : <>
                                  {item.quantity} ×{" "}
                                  {item.ticket.price === 0
                                    ? "FREE"
                                    : `₹${item.ticket.price.toLocaleString()}`}
                                </>}
                          </p>
                        </div>

                        {isNuscHomeMatchEvent ? (
                          <span className="shrink-0 rounded-full bg-gray-100 px-3 py-1 text-xs font-semibold text-gray-700">
                            Qty: {item.quantity}
                          </span>
                        ) : (
                          <p className="font-semibold text-gray-900 text-right">
                            {item.ticket.price === 0
                              ? "FREE"
                              : `₹${(item.ticket.price * item.quantity).toLocaleString()}`}
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Coupon Section */}
                {!isFreeEvent && !isNuscHomeMatchEvent && (
                  <div className="border-t border-gray-200 mt-6 pt-6">
                    <div className="flex flex-col sm:flex-row gap-3">
                      <Input
                        placeholder="Enter coupon code"
                        value={couponCode}
                        onChange={(e) =>
                          setCouponCode(e.target.value.toUpperCase())
                        }
                        className="flex-1"
                      />
                      <Button
                        onClick={handleApplyCoupon}
                        disabled={couponApplying || !couponCode.trim()}
                        variant="outline"
                        className="sm:w-auto w-full"
                      >
                        {couponApplying ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          "Apply"
                        )}
                      </Button>
                    </div>

                    {couponError && (
                      <p className="text-xs text-red-600 mt-2">
                        {couponError}
                      </p>
                    )}

                    {appliedCoupon && (
                      <p className="text-xs text-green-600 mt-2">
                        Code {appliedCoupon.code} applied
                      </p>
                    )}
                  </div>
                )}

                {hornbillFeeSplit && selectedHornbillDate && (
                  <div className="mt-5 flex items-center justify-between rounded-xl bg-amber-50 px-4 py-3 text-sm">
                    <span className="font-medium text-gray-700">Visit date</span>
                    <span className="font-semibold text-gray-900">{new Date(`${selectedHornbillDate}T12:00:00`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", year: "numeric" })}</span>
                  </div>
                )}

                {/* Totals */}
                <div className={isNuscHomeMatchEvent ? "mt-4 space-y-3" : "border-t border-gray-200 mt-6 pt-6 space-y-3"}>

                  {!isNuscHomeMatchEvent && (
                    <div className="flex justify-between text-sm text-gray-600">
                      <span>Subtotal</span>
                      <span>
                        {subtotalAmount === 0
                          ? "FREE"
                          : `₹${subtotalAmount.toLocaleString()}`}
                      </span>
                    </div>
                  )}

                  {discountAmount > 0 && (
                    <div className="flex justify-between text-sm text-green-600">
                      <span>Discount</span>
                      <span>-₹{discountAmount.toLocaleString()}</span>
                    </div>
                  )}

                  {!isFreeEvent && subtotalAmount > 0 && (
                    hornbillFeeSplit ? (
                      <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4 space-y-3">
                        <div className="flex items-center justify-between gap-3">
                          <div>
                            <p className="text-sm font-semibold text-gray-900">{isHornbillMusicFestival ? "Hornbill Music Festival" : "Hornbill Festival"}</p>
                            <p className="text-xs text-gray-600">Transparent price breakdown · {totalTicketQuantity} {totalTicketQuantity === 1 ? "ticket" : "tickets"}</p>
                          </div>
                          <span className="rounded-full bg-white px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide text-amber-800">Festival pass</span>
                        </div>
                        {Array.from(selectedTickets.values()).map(({ ticket, quantity }) => (
                          <div key={ticket._id} className="border-t border-amber-200 pt-2.5">
                            <p className="mb-1.5 truncate text-xs font-medium text-gray-700">{ticket.name}</p>
                            <div className="space-y-1 text-xs text-gray-600">
                              <div className="flex justify-between"><span>Ticket fee ({quantity} × ₹{hornbillFeeSplit.ticketFee})</span><span>₹{(quantity * hornbillFeeSplit.ticketFee).toLocaleString("en-IN")}</span></div>
                              <div className="flex justify-between"><span>Festival Sustainability Fund ({quantity} × ₹50)</span><span>₹{(quantity * hornbillFeeSplit.sustainability).toLocaleString("en-IN")}</span></div>
                              <div className="flex justify-between border-t border-dashed border-amber-200 pt-1.5 font-semibold text-gray-900"><span>Festival ticket total</span><span>₹{(quantity * hornbillFeeSplit.total).toLocaleString("en-IN")}</span></div>
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : isNuscHomeMatchEvent ? (
                      <NuscPriceBreakdown
                        compact
                        items={Array.from(selectedTickets.values()).map(({ ticket, quantity }) => ({
                          passId: Object.keys(NUSC_PASS_TICKET_TYPE_NAMES).find((id) => NUSC_PASS_TICKET_TYPE_NAMES[id] === ticket.name) || "",
                          quantity,
                          actualUnitPrice: typeof ticket.basePrice === "number" ? ticket.basePrice : ticket.price,
                        }))}
                        totalPayable={payableAmount}
                      />
                    ) : (
                      <CheckoutDetailedBreakdown
                        selectedTickets={selectedTickets}
                        convenience={event?.convenience}
                      />
                    )
                  )}

                  {(!isNuscHomeMatchEvent || isFreeEvent) && (
                    <div className="flex justify-between text-lg font-semibold text-gray-900 pt-2">
                      <span>{isFreeEvent ? "RSVP Status" : "Total"}</span>
                      <span>
                        {payableAmount === 0
                          ? "Confirmed"
                          : `₹${payableAmount.toLocaleString()}`}
                      </span>
                    </div>
                  )}
                </div>
              </div>

              {/* Terms */}
              <label className="flex items-start gap-3 mb-8 cursor-pointer">
                <Checkbox
                  checked={acceptedTerms}
                  onCheckedChange={(checked) =>
                    setAcceptedTerms(checked as boolean)
                  }
                  className="mt-1"
                />
                <span className="text-sm text-gray-700 leading-relaxed">
                  I accept the{" "}
                  <button
                    type="button"
                    onClick={() => setTermsModalOpen(true)}
                    className="font-semibold underline hover:text-black"
                  >
                    Terms and Conditions
                  </button>
                </span>
              </label>

              {/* Buttons */}
              <div className="flex flex-col sm:flex-row gap-4">

                <button
                  onClick={() => setCurrentStep(1)}
                  className="w-full sm:w-auto px-6 py-3 sm:py-4 border border-gray-300 text-gray-700 font-semibold rounded-xl hover:bg-gray-50 transition"
                >
                  Back
                </button>

                <button
                  onClick={handleBooking}
                  disabled={isVenueOnlyNuscMatch || isBooking || paymentPending || !acceptedTerms}
                  className="
           w-full
    py-3 sm:py-4
    bg-red-600
    text-white
    font-semibold
    text-base sm:text-lg
    rounded-xl
    shadow-lg
    hover:bg-red-700
    active:scale-[0.98]
    transition-all duration-200 ease-in-out
    disabled:opacity-50
    disabled:cursor-not-allowed
    disabled:shadow-none
        "
                >
                  {isBooking ? (
                    <span className="flex items-center justify-center gap-2">
                      <Loader2 className="w-5 h-5 animate-spin" />
                      Processing...
                    </span>
                  ) : isFreeEvent ? (
                    "Confirm RSVP"
                  ) : paymentPending ? (
                    "Finishing your tickets"
                  ) : (
                    "Proceed to Payment"
                  )}
                </button>
                {paymentPending && (
                  <p className="mt-2 text-sm text-amber-700" role="status">
                    Payment was received. Ticket issuance is still processing, and you do not need to pay again. Your dashboard will show the tickets once recovery completes.
                  </p>
                )}

              </div>
            </div>
          )}

        </div>
      </div>

      {currentStep === 1 && isNuscHomeMatchEvent && (
        <div className="lg:hidden fixed bottom-16 inset-x-0 z-40 border-t border-gray-100 bg-white/95 px-4 py-3 shadow-[0_-4px_16px_rgba(0,0,0,0.08)] backdrop-blur-sm">
          <button
            type="button"
            onClick={handleProceed}
            disabled={isVenueOnlyNuscMatch || selectedTickets.size === 0 || (isNuscHomeMatchEvent && (!hasRequiredGeneralZones || hasPausedNuscSelection || !nuscPauseStateReady))}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-red-600 px-5 py-3 text-base font-semibold text-white shadow-md transition-colors hover:bg-red-700 active:bg-red-800 disabled:cursor-not-allowed disabled:opacity-50 disabled:shadow-none"
          >
            {isFreeEvent ? "Continue to RSVP review" : "Continue to review"}
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Payment Processing Overlay */}
      {isProcessingPayment && (
        <div className="fixed inset-0 bg-black/80 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-lg p-6 sm:p-8 max-w-sm w-full text-center">
            <Loader2 className="w-16 h-16 animate-spin mx-auto mb-4 text-gray-400" />
            <h3 className="text-xl font-bold text-gray-900 mb-2">
              {isFreeEvent ? 'Confirming RSVP' : 'Processing Payment'}
            </h3>
            <p className="text-gray-600">
              {isFreeEvent ? 'Please wait...' : 'Do not close this window...'}
            </p>
          </div>
        </div>
      )}

      {/* Terms Modal */}
      <Dialog open={termsModalOpen} onOpenChange={setTermsModalOpen}>
        <DialogContent className="max-w-4xl max-h-[80vh] overflow-y-auto mx-4">
          <DialogHeader>
            <DialogTitle>Terms & Conditions</DialogTitle>
            {isHMFEvent && <DialogDescription>Hornbill Music Festival 2026</DialogDescription>}
          </DialogHeader>
          <div className="prose max-w-none">
            {isHFEvent ? (
              <HornbillFestivalTerms2026 />
            ) : (
              <HMFTermsContent />
            )}
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={isSeatingMapOpen} onOpenChange={setIsSeatingMapOpen}>
        <DialogContent className="w-[calc(100vw-2rem)] max-w-6xl max-h-[90vh] overflow-y-auto p-3 sm:p-5">
          <DialogHeader>
            <DialogTitle>Stadium seating map</DialogTitle>
            <DialogDescription>Find General zones G-1 through G-5 and other seating areas.</DialogDescription>
          </DialogHeader>
          <Image
            src="/images/site-map.webp"
            alt="Map showing General seating zones G-1 through G-5, Premium seating, United Suite, and stadium gates"
            width={1600}
            height={900}
            sizes="(max-width: 768px) calc(100vw - 56px), 1152px"
            className="h-auto max-h-[72vh] w-full object-contain"
          />
        </DialogContent>
      </Dialog>

      <Footer />
    </div>
  );
}
