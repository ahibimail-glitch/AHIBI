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
    return () => { cancelled = true; };
  }, []);
  useEffect(()=>{ try{ const saved=localStorage.getItem("hornbillFestivalMerchCart"); if(saved)setCart(JSON.parse(saved)); }catch{} finally{setCartReady(true);} },[]);
  useEffect(()=>{ if(!cartReady)return; try{localStorage.setItem("hornbillFestivalMerchCart",JSON.stringify(cart));}catch{} },[cart,cartReady]);
  useEffect(()=>{ if(user?.name)setAddress(a=>({...a,fullName:a.fullName||user.name||"",phone:a.phone||user.phone||""})); },[user]);
  useEffect(()=>{ if(!document.querySelector('script[data-razorpay-checkout]')){const s=document.createElement("script");s.src="https://checkout.razorpay.com/v1/checkout.js";s.async=true;s.dataset.razorpayCheckout="true";document.body.appendChild(s);} },[]);

  function variantImages(p:Product,selectedColor=color,selectedDesign=design){
    const rows=p.variantMockups||[];
    const match=rows.filter(row=>(!row.color||row.color===selectedColor)&&(!row.design||row.design===selectedDesign)).sort((a,b)=>(Number(!!b.color)+Number(!!b.design))-(Number(!!a.color)+Number(!!a.design)))[0];
    return match?.images?.length?match.images:(p.images?.length?p.images:[p.image]);
  }
  function openProduct(p:Product){
    const nextDesign=p.designs?.[0]||"";const nextColor=p.colors?.[0]||"";
    setSelected(p);setDesign(nextDesign);setColor(nextColor);setSize(p.sizes?.[0]||"");setUnitMode("single");
    setActiveImage(variantImages(p,nextColor,nextDesign)[0]||p.image);setMix(Object.fromEntries((p.designs||[]).map(d=>[d,0])));
  }
  function changeVariant(nextColor:string,nextDesign:string){
    setColor(nextColor);setDesign(nextDesign);
    if(selected)setActiveImage(variantImages(selected,nextColor,nextDesign)[0]||selected.image);
  }
  function addToCart(){
    if(!selected)return;
    const isBundle=unitMode==="pack"&&selected.bundlePricing?.enabled;
    const packSize=isBundle?Number(selected.bundlePricing?.packSize):Number(selected.packSize||0);
    const bundled=isBundle||!!selected.packSize;
    if(bundled&&(!packSize||Object.values(mix).reduce((a,b)=>a+b,0)!==packSize)){toast.error("Choose exactly "+packSize+" designs for this pack.");return;}
    const units=bundled?packSize:(Number(selected.packSize)||1);
    if(selected.inventoryTracked&&units>Number(selected.stockQuantity||0)){toast.error("This item is currently out of stock.");return;}
    const price=isBundle?Number(selected.bundlePricing?.packPrice):selected.price;
    const variant={sku:selected.sku,name:selected.name,price,image:variantImages(selected,color,design)[0]||selected.image,design:bundled?"":design,color,size,designMix:bundled?mix:undefined,unitMode:isBundle?"pack":"single" as const,stockLimit:selected.inventoryTracked?Math.floor(Number(selected.stockQuantity||0)/units):10};
    const key=JSON.stringify([variant.sku,variant.design,variant.color,variant.size,variant.designMix,variant.unitMode]);
    setCart(prev=>{const i=prev.findIndex(x=>JSON.stringify([x.sku,x.design,x.color,x.size,x.designMix,x.unitMode||"single"])===key);if(i<0)return [...prev,{...variant,quantity:1}];return prev.map((x,j)=>j===i?{...x,quantity:Math.min(x.quantity+1,10,variant.stockLimit)}:x);});
    setSelected(null);setCartOpen(true);toast.success("Added to your bag");
  }
  function updateQuantity(index:number,delta:number){
    setCart(prev=>prev.flatMap((x,i)=>i!==index?[x]:x.quantity+delta<1?[]:[{...x,quantity:Math.min(10,x.stockLimit||10,x.quantity+delta)}]));
  }
  function setMixCount(name:string,delta:number,max:number){
    setMix(prev=>{const count=Object.values(prev).reduce((a,b)=>a+b,0);const next=Math.max(0,Math.min(10,(prev[name]||0)+delta));if(delta>0&&count>=max)return prev;return {...prev,[name]:next};});
  }

  async function payNow(){
    if(!cart.length){toast.error("Your bag is empty.");return;}
    if(!isAuthenticated){window.location.href=createAuthRedirectUrl("/hornbill-merch-store");return;}
    if(!address.fullName||!/^\+?[0-9]{10,15}$/.test(address.phone)||!address.addressLine1||!address.city||!address.state||!address.postalCode){toast.error("Please complete your delivery details.");return;}
    if(!window.Razorpay){toast.error("Payment is loading. Please try again in a moment.");return;}
    setPaying(true);
    try{
      const token=localStorage.getItem("token");
      const response=await fetch("/api/hornbill-festival-merch/orders",{method:"POST",headers:{"Content-Type":"application/json",...(token?{Authorization:"Bearer "+token}:{})},body:JSON.stringify({items:cart.map(({sku,quantity,design,color,size,designMix,unitMode})=>({sku,quantity,design,color,size,designMix,unitMode})),shippingAddress:address})});
      const payload=await response.json();
      if(!response.ok||!payload?.success)throw new Error(payload?.message||"Could not create your order.");
      const d=payload.data;
      const checkout=new window.Razorpay!({
        key:d.keyId,amount:d.amount,currency:d.currency,name:"Hornbill Festival Merch",description:"Official Hornbill Festival collection",
        order_id:d.razorpayOrderId,prefill:{name:address.fullName,email:user?.email||"",contact:address.phone},
        theme:{color:"#dc1743"},
        handler:async(payment:any)=>{
          try{
            const verify=await fetch("/api/hornbill-merch/orders/verify-payment",{method:"POST",headers:{"Content-Type":"application/json",...(token?{Authorization:"Bearer "+token}:{})},body:JSON.stringify({merchOrderId:d.orderId,razorpay_order_id:payment.razorpay_order_id,razorpay_payment_id:payment.razorpay_payment_id,razorpay_signature:payment.razorpay_signature})});
            const result=await verify.json();if(!verify.ok||!result?.success)throw new Error(result?.message||"Payment verification failed.");
            setCart([]);setConfirmedOrderId(result?.data?.orderId||d.orderId||"");setPaid(true);toast.success("Your order is confirmed.");
          }catch(error:any){setPaying(false);toast.error(error.message||"We could not verify payment. Contact support with your payment ID.");}
        },
        modal:{ondismiss:()=>setPaying(false)}
      });
      checkout.open();
    }catch(error:any){toast.error(error.message||"Checkout failed. Please try again.");setPaying(false);}
  }

  return <main />;
}
