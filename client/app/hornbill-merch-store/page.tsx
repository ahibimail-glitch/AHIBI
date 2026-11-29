"use client";

import { useEffect, useMemo, useState } from "react";
import Image from "next/image";
import { motion, AnimatePresence, useScroll, useTransform } from "framer-motion";
import { ArrowDown, ArrowRight, Check, Minus, Plus, Search, ShoppingBag, Sparkles, X } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/hooks/useAuth";
import { createAuthRedirectUrl } from "@/utils/redirectUtils";

type Product = {
  id:string; sku:string; name:string; category:string; price:number; image:string; images?:string[]; featured?:boolean; description:string;
  details:string[]; designs?:string[]; colors?:string[]; sizes?:string[]; packSize?:number; packLabel?:string;
  material?:string; gsm?:string; fitType?:string; sizeChart?:Record<string,string[]>; sizeChartUrl?:string;
  inventoryTracked?:boolean; stockQuantity?:number; bundlePricing?:{enabled?:boolean;packSize?:number;packPrice?:number};
  variantMockups?:{color:string;design:string;images:string[]}[];
};
type Line = { sku:string; name:string; price:number; image:string; quantity:number; design?:string; color?:string; size?:string; designMix?:Record<string,number>; unitMode?:"single"|"pack"; stockLimit?:number };
type Address = { fullName:string; phone:string; addressLine1:string; addressLine2:string; city:string; state:string; postalCode:string; country:string };
const money = (n:number) => new Intl.NumberFormat("en-IN",{style:"currency",currency:"INR",maximumFractionDigits:0}).format(n);
const designs=["Bamboo Grove","Hornbill in Bloom","Kisama Lily","Orchid","Rhododendron Bloom","Shoots","Postcard Hornbill"];

export default function HornbillMerchStore() {
  const { user, isAuthenticated } = useAuth({ redirectPath:null });
  const [products,setProducts]=useState<Product[]>([]);
  const [categories,setCategories]=useState<string[]>(["All pieces","Apparel","Carry","Home","Collectibles"]);
  const [categoryShowcase,setCategoryShowcase]=useState<Record<string,string[]>>({});
  const [loading,setLoading]=useState(true);
  const [category,setCategory]=useState("All pieces");
  const [query,setQuery]=useState("");
  const [selected,setSelected]=useState<Product|null>(null);
  const [activeImage,setActiveImage]=useState("");
  const [design,setDesign]=useState("");
  const [color,setColor]=useState("");
  const [size,setSize]=useState("");
  const [mix,setMix]=useState<Record<string,number>>({});
  const [unitMode,setUnitMode]=useState<"single"|"pack">("single");
  const [confirmedOrderId,setConfirmedOrderId]=useState("");
  const [cart,setCart]=useState<Line[]>([]);
  const [cartReady,setCartReady]=useState(false);
  const [cartOpen,setCartOpen]=useState(false);
  const [checkoutOpen,setCheckoutOpen]=useState(false);
  const [paying,setPaying]=useState(false);
  const [paid,setPaid]=useState(false);
  const [address,setAddress]=useState<Address>({fullName:"",phone:"",addressLine1:"",addressLine2:"",city:"",state:"",postalCode:"",country:"India"});
  const { scrollYProgress }=useScroll();
  const heroY=useTransform(scrollYProgress,[0,0.25],[0,90]);
  const total=useMemo(()=>cart.reduce((s,x)=>s+x.price*x.quantity,0),[cart]);
  const itemCount=useMemo(()=>cart.reduce((s,x)=>s+x.quantity,0),[cart]);
  const visible=useMemo(()=>products.filter(p=>(category==="All pieces"||p.category===category)&&(!query||p.name.toLowerCase().includes(query.toLowerCase())||p.description.toLowerCase().includes(query.toLowerCase()))),[products,category,query]);

  useEffect(() => {
    let cancelled = false;
    const loadCatalog = async () => {
      try {
        const response = await fetch("/api/hornbill-festival-merch/catalog");
        if (!response.ok) throw new Error("catalog API unavailable");
        const payload = await response.json();
        if (!payload?.success || !Array.isArray(payload?.data?.products)) throw new Error("invalid catalog response");
        if (!cancelled) {
          setProducts(payload.data.products);
          setCategories(["All pieces", ...(payload.data.categories || [])]);
          setCategoryShowcase(payload.data.categoryShowcase || {});
        }
      } catch {
        try {
          const fallback = await fetch("/hornbill-merch/catalog.json");
          if (!fallback.ok) throw new Error("catalog file unavailable");
          const payload = await fallback.json();
          if (!cancelled) {
            const fallbackProducts: Product[] = payload.products || [];
            setProducts(fallbackProducts);
            setCategories(["All pieces", ...Array.from(new Set(fallbackProducts.map((product) => product.category)))]);
            setCategoryShowcase(payload.categoryShowcase || {});
          }
        } catch {
          if (!cancelled) toast.error("The collection could not load. Please refresh.");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void loadCatalog();
    return <main />;
}
