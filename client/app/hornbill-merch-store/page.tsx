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
    const variant={sku:selected.sku,name:selected.name,price,image:variantImages(selected,color,design)[0]||selected.image,design:bundled?"":design,color,size,designMix:bundled?mix:undefined,unitMode:(isBundle?"pack":"single") as "single"|"pack",stockLimit:selected.inventoryTracked?Math.floor(Number(selected.stockQuantity||0)/units):10};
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

  return (<main className="min-h-screen bg-[#edf3f5] text-[#24263b] selection:bg-[#e21d48] selection:text-white">
    <div className="fixed left-0 top-0 z-[70] h-1 w-full"><motion.div className="h-full origin-left bg-[#e21d48]" style={{scaleX:scrollYProgress}}/></div>
    <header className="relative z-20 flex items-center justify-between border-b border-[#22263a]/10 bg-[#edf3f5]/90 px-5 py-4 backdrop-blur md:px-12">
      <a href="/" className="flex items-center gap-3"><span className="text-2xl font-black tracking-tight">A<span className="text-[#e21d48]">H</span>IBI</span><span className="hidden border-l border-[#24263b]/20 pl-3 text-[10px] font-bold uppercase tracking-[.24em] sm:block">Hornbill Festival<br/>Official Merch 2026</span></a>
      <nav className="hidden gap-8 text-xs font-bold uppercase tracking-[.16em] md:flex"><a href="#collection" className="hover:text-[#e21d48]">Collection</a><a href="#story" className="hover:text-[#e21d48]">The story</a><a href="#shipping" className="hover:text-[#e21d48]">Shipping</a></nav>
      <button onClick={()=>{setPaid(false);setCartOpen(true);}} className="relative flex items-center gap-2 rounded-full bg-[#24263b] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#e21d48]"><ShoppingBag size={17}/> Bag <span className="rounded-full bg-white/15 px-2 py-0.5 text-xs">{itemCount}</span></button>
    </header>

    <section className="relative min-h-[82vh] overflow-hidden px-5 pb-16 pt-14 md:min-h-[88vh] md:px-12 md:pt-20">
      <motion.div style={{y:heroY}} className="absolute inset-0 opacity-35">
        <div className="absolute -right-20 top-20 h-[45vw] w-[45vw] rounded-full bg-[#cbd8ea] blur-3xl"/>
        <div className="absolute -left-24 bottom-0 h-[36vw] w-[36vw] rounded-full bg-[#edc9cb] blur-3xl"/>
      </motion.div>
      <div className="relative mx-auto grid max-w-7xl items-center gap-10 md:grid-cols-[.82fr_1.18fr]">
        <div className="relative z-10">
          <motion.p initial={{opacity:0,y:16}} animate={{opacity:1,y:0}} transition={{duration:.55}} className="mb-5 flex items-center gap-2 text-[10px] font-bold uppercase tracking-[.32em] text-[#e21d48]"><Sparkles size={14}/> A little piece of Kisama</motion.p>
          <motion.h1 initial={{opacity:0,y:24}} animate={{opacity:1,y:0}} transition={{duration:.7,delay:.08}} className="max-w-xl font-serif text-6xl leading-[.93] tracking-[-.055em] md:text-8xl">Take the<br/><span className="italic text-[#e21d48]">festival</span><br/>with you.</motion.h1>
          <motion.p initial={{opacity:0,y:18}} animate={{opacity:1,y:0}} transition={{duration:.65,delay:.2}} className="mt-7 max-w-md text-base leading-7 text-[#55596d] md:text-lg">Wear the colours. Keep the memories. Explore the official Hornbill Festival collection, made for the days that stay with you.</motion.p>
          <motion.a initial={{opacity:0}} animate={{opacity:1}} transition={{delay:.45}} href="#collection" className="mt-9 inline-flex items-center gap-3 rounded-full bg-[#e21d48] px-7 py-4 text-sm font-bold uppercase tracking-[.12em] text-white shadow-[0_14px_35px_rgba(226,29,72,.24)] transition hover:-translate-y-1 hover:bg-[#c5163c]">Explore the collection <ArrowDown size={17}/></motion.a>
          <p className="mt-8 text-xs font-semibold uppercase tracking-[.16em] text-[#777b8d]">Prices include GST <span className="mx-2 text-[#e21d48]">•</span> Free delivery across India</p>
        </div>
        <motion.div initial={{opacity:0,scale:.95,rotate:1}} animate={{opacity:1,scale:1,rotate:0}} transition={{duration:.8,ease:"easeOut"}} className="relative mx-auto w-full max-w-2xl">
          <div className="absolute -left-4 top-1/4 z-10 rounded-full bg-white px-4 py-2 text-[10px] font-bold uppercase tracking-[.2em] shadow-lg md:-left-7">Festival keepsakes</div>
          <motion.div animate={{y:[0,-12,0],rotate:[0,.5,0]}} transition={{duration:7,repeat:Infinity,ease:"easeInOut"}} className="relative aspect-[1/1] overflow-hidden rounded-[2rem] bg-[#d9d6d7] shadow-2xl">
            <Image src="/hornbill-merch/HBF-RNT.jpg" alt="Hornbill Festival official merchandise" fill priority className="object-cover"/>
            <div className="absolute inset-0 bg-gradient-to-t from-[#151727]/45 via-transparent to-transparent"/>
            <div className="absolute bottom-6 left-6 right-6 flex items-end justify-between text-white md:bottom-8 md:left-8"><div><span className="text-[10px] font-bold uppercase tracking-[.22em]">Official collection</span><p className="mt-1 font-serif text-3xl italic md:text-4xl">2026 · Nagaland</p></div><span className="grid h-12 w-12 place-items-center rounded-full border border-white/50 backdrop-blur"><ArrowRight/></span></div>
          </motion.div>
          <motion.div animate={{rotate:[-8,-4,-8],y:[0,7,0]}} transition={{duration:8,repeat:Infinity,ease:"easeInOut"}} className="absolute -bottom-5 -left-4 hidden w-36 overflow-hidden rounded-2xl border-4 border-[#edf3f5] shadow-xl sm:block md:-left-10 md:w-48"><div className="relative aspect-[4/3]"><Image src="/hornbill-merch/HBF-MUG.jpg" alt="Hornbill Festival ceramic mug" fill className="object-cover"/></div></motion.div>
          <div className="absolute -right-3 top-12 -z-10 h-24 w-24 rounded-full border border-[#e21d48]/35 md:-right-8 md:h-32 md:w-32"/>
        </motion.div>
      </div>
      <div className="relative mx-auto mt-20 flex max-w-7xl items-center gap-4 border-t border-[#24263b]/15 pt-5 text-[10px] font-bold uppercase tracking-[.2em] text-[#74788a]"><span>Designed in the spirit of Nagaland</span><span className="h-px flex-1 bg-[#24263b]/15"/><span>01 / 10</span></div>
    </section>

    {products.some(p=>p.featured)&&<section className="px-5 py-14 md:px-12 md:py-20"><div className="mx-auto max-w-7xl"><p className="text-[10px] font-bold uppercase tracking-[.3em] text-[#e21d48]">Selected for you</p><h2 className="mt-2 font-serif text-4xl md:text-5xl">Festival favourites.</h2><div className="mt-6 grid grid-cols-2 gap-3 md:grid-cols-4">{products.filter(p=>p.featured).slice(0,4).map(p=><button key={p.sku} onClick={()=>openProduct(p)} className="group text-left"><div className="relative aspect-square overflow-hidden rounded-2xl bg-white"><Image src={p.image} alt={p.name} fill sizes="(max-width:768px) 50vw,25vw" className="object-cover transition duration-500 group-hover:scale-105"/></div><div className="mt-2 flex justify-between gap-2"><span className="font-serif">{p.name}</span><b className="text-sm">{money(p.price)}</b></div></button>)}</div></div></section>}

    <section id="story" className="overflow-hidden bg-[#25283d] px-5 py-20 text-[#f5f4ef] md:px-12 md:py-28">
      <motion.div initial={{opacity:0,y:30}} whileInView={{opacity:1,y:0}} viewport={{once:true,amount:.4}} transition={{duration:.7}} className="mx-auto grid max-w-7xl gap-8 md:grid-cols-[.7fr_1.3fr] md:items-end">
        <p className="text-xs font-bold uppercase tracking-[.25em] text-[#ee6680]">Keepsakes of Kisama</p>
        <h2 className="max-w-4xl font-serif text-4xl leading-tight tracking-[-.03em] md:text-6xl">Every piece carries a little colour, craft and <i className="text-[#f0b74c]">festival spirit.</i></h2>
      </motion.div>
      <div className="mx-auto mt-12 flex max-w-7xl gap-2 overflow-hidden border-t border-white/15 pt-4 text-[9px] font-semibold uppercase tracking-[.24em] text-white/55"><span>Rhododendron</span><span>✳</span><span>Hornbill</span><span>✳</span><span>Bamboo</span><span>✳</span><span>Orchid</span><span>✳</span><span>Made for memories</span></div>
    </section>

    <section id="collection" className="px-5 py-20 md:px-12 md:py-28">
      <div className="mx-auto max-w-7xl">
        <div className="flex flex-col justify-between gap-7 md:flex-row md:items-end">
          <div><p className="text-[10px] font-bold uppercase tracking-[.3em] text-[#e21d48]">The collection</p><h2 className="mt-3 font-serif text-5xl tracking-[-.04em] md:text-7xl">Find your piece.</h2></div>
          <div className="relative w-full md:max-w-xs"><Search className="absolute left-4 top-1/2 -translate-y-1/2 text-[#85899a]" size={16}/><input aria-label="Search merchandise" value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search the collection" className="w-full rounded-full border border-[#24263b]/15 bg-white/70 py-3 pl-11 pr-4 text-sm outline-none transition focus:border-[#e21d48]"/></div>
        </div>
        <div className="mt-8 flex gap-2 overflow-x-auto pb-2">{categories.map(c=><button key={c} onClick={()=>setCategory(c)} className={"whitespace-nowrap rounded-full px-5 py-2.5 text-xs font-bold transition "+(category===c?"bg-[#24263b] text-white":"border border-[#24263b]/15 text-[#575a6b] hover:border-[#e21d48] hover:text-[#e21d48]")}>{c}</button>)}</div>
        {category!=="All pieces"&&(categoryShowcase[category]||[]).length>=3&&<div className="mt-6 grid grid-cols-3 gap-2 md:grid-cols-6">{categoryShowcase[category].map((src,i)=><div key={src+i} className="relative aspect-[1.4] overflow-hidden rounded-xl bg-white"><Image src={src} alt={category+" showcase "+(i+1)} fill sizes="25vw" className="object-cover"/></div>)}</div>}
        {loading?<div className="grid grid-cols-2 gap-4 py-12 md:grid-cols-3 xl:grid-cols-4">{Array.from({length:8}).map((_,i)=><div key={i} className="aspect-[.8] animate-pulse rounded-3xl bg-white/70"/>)}</div>:<div className="mt-8 grid grid-cols-2 gap-3 sm:gap-5 md:grid-cols-3 xl:grid-cols-4">
          {visible.map((p,i)=><motion.button key={p.sku} type="button" onClick={()=>openProduct(p)} initial={{opacity:0,y:25}} whileInView={{opacity:1,y:0}} viewport={{once:true,amount:.15}} transition={{duration:.45,delay:(i%4)*.05}} whileHover={{y:-7}} className="group text-left">
            <div className="relative aspect-[.82] overflow-hidden rounded-2xl bg-[#dedbdd] sm:rounded-3xl">
              <Image src={(p.images||[p.image])[0]||p.image} alt={p.name} fill sizes="(max-width: 640px) 50vw, (max-width: 1200px) 33vw, 25vw" className="object-cover transition duration-700 group-hover:scale-105"/>
              <span className="absolute left-3 top-3 rounded-full bg-[#edf3f5]/90 px-3 py-1.5 text-[9px] font-bold uppercase tracking-[.14em] backdrop-blur">{p.category}</span>
              {((p.images||[]).length+(p.variantMockups||[]).reduce((n,row)=>n+(row.images||[]).length,0))>1&&<span className="absolute right-3 top-3 rounded-full bg-[#24263b]/80 px-2.5 py-1.5 text-[9px] font-bold text-white backdrop-blur">{(p.images||[]).length+(p.variantMockups||[]).reduce((n,row)=>n+(row.images||[]).length,0)} photos</span>}
              {p.inventoryTracked&&<span className="absolute bottom-3 left-3 rounded-full bg-white/90 px-2.5 py-1 text-[9px] font-bold">{Number(p.stockQuantity||0)>0?Number(p.stockQuantity)+" left":"Sold out"}</span>}<span className="absolute bottom-3 right-3 grid h-10 w-10 translate-y-2 place-items-center rounded-full bg-[#e21d48] text-white opacity-0 shadow-lg transition duration-300 group-hover:translate-y-0 group-hover:opacity-100"><Plus size={18}/></span>
            </div>
            <div className="px-1 pt-3 sm:px-2 sm:pt-4"><div className="flex items-start justify-between gap-2"><h3 className="font-serif text-base leading-tight sm:text-xl">{p.name}</h3><span className="shrink-0 text-sm font-bold">{money(p.price)}</span></div><p className="mt-1 text-[11px] text-[#777b8b] sm:text-xs">{p.packLabel||p.details[0]}</p></div>
          </motion.button>)}
        </div>}
        {!loading&&!visible.length&&<p className="py-16 text-center text-sm text-[#777b8b]">No pieces match that search.</p>}
      </div>
    </section>

    <section id="shipping" className="mx-5 mb-20 rounded-[2rem] bg-[#e21d48] px-6 py-10 text-white md:mx-12 md:mb-28 md:px-12 md:py-14">
      <div className="mx-auto flex max-w-7xl flex-col justify-between gap-7 md:flex-row md:items-center"><div><p className="text-[10px] font-bold uppercase tracking-[.27em] text-white/70">Made easy</p><h2 className="mt-2 font-serif text-4xl md:text-5xl">The festival comes to you.</h2><p className="mt-3 text-sm text-white/80">GST is included in every listed price. Shipping is on us across India.</p></div><button onClick={()=>setCartOpen(true)} className="flex w-fit items-center gap-3 rounded-full bg-white px-6 py-3.5 text-sm font-bold text-[#24263b] transition hover:-translate-y-1">Open your bag <ArrowRight size={17}/></button></div>
    </section>
    <footer className="flex flex-col justify-between gap-4 border-t border-[#24263b]/10 px-5 py-8 text-xs text-[#777b8b] md:flex-row md:px-12"><span>© 2026 AHIBI · Official Hornbill Festival Merchandise</span><span>Made for festival memories, wherever you are.</span></footer>

    <AnimatePresence>
      {selected&&<motion.div className="fixed inset-0 z-50 flex items-end justify-center bg-[#141625]/55 p-0 backdrop-blur-sm md:items-center md:p-6" initial={{opacity:0}} animate={{opacity:1}} exit={{opacity:0}} onClick={()=>setSelected(null)}>
        <motion.div role="dialog" aria-modal="true" aria-labelledby="product-title" onClick={e=>e.stopPropagation()} initial={{y:60,opacity:0}} animate={{y:0,opacity:1}} exit={{y:50,opacity:0}} className="max-h-[94vh] w-full overflow-y-auto rounded-t-[2rem] bg-[#f8f8f4] p-5 shadow-2xl md:max-w-4xl md:rounded-[2rem] md:p-8">
          <div className="mb-5 flex items-center justify-between"><span className="text-[10px] font-bold uppercase tracking-[.22em] text-[#e21d48]">{selected.category} · {selected.sku}</span><button onClick={()=>setSelected(null)} aria-label="Close product details" className="grid h-10 w-10 place-items-center rounded-full border border-[#24263b]/10"><X size={18}/></button></div>
          <div className="grid gap-6 md:grid-cols-[.9fr_1.1fr]">
            <div><div className="relative aspect-square overflow-hidden rounded-2xl bg-[#dedbdd]"><Image src={activeImage||selected.image} alt={selected.name} fill sizes="(max-width:768px) 100vw, 45vw" className="object-cover"/></div>{variantImages(selected).length>1&&<div className="mt-3 flex gap-2 overflow-x-auto">{variantImages(selected).map((src,index)=><button type="button" key={src+index} onClick={()=>setActiveImage(src)} aria-label={"Show product image "+(index+1)} className={"relative h-16 w-16 shrink-0 overflow-hidden rounded-lg border-2 "+((activeImage||selected.image)===src?"border-[#e21d48]":"border-transparent")}><Image src={src} alt="" fill sizes="64px" className="object-cover"/></button>)}</div>}</div>
            <div className="flex flex-col">
              <h2 id="product-title" className="font-serif text-4xl leading-tight">{selected.name}</h2><p className="mt-2 text-2xl font-bold">{money(selected.price)} <span className="text-xs font-medium text-[#777b8b]">incl. GST</span></p><p className="mt-4 text-sm leading-6 text-[#666a7b]">{selected.description}</p>
              <div className="mt-5 flex flex-wrap gap-2">{[selected.material,selected.gsm,selected.fitType,...(selected.details||[])].filter(Boolean).map(d=><span key={d} className="rounded-full bg-[#e9edf0] px-3 py-1.5 text-[10px] font-semibold text-[#535769]">{d}</span>)}</div>
              {selected.designs&&<label className="mt-5 block text-xs font-bold uppercase tracking-[.12em]">Design<select value={design} onChange={e=>changeVariant(color,e.target.value)} className="mt-2 w-full rounded-xl border border-[#24263b]/15 bg-white px-3 py-3 text-sm font-medium normal-case tracking-normal outline-none focus:border-[#e21d48]">{selected.designs.map(v=><option key={v}>{v}</option>)}</select></label>}
              {selected.colors&&<div className="mt-4"><p className="text-xs font-bold uppercase tracking-[.12em]">Colour <span className="font-normal normal-case text-[#777b8b]">{color}</span></p><div className="mt-2 flex gap-2">{selected.colors.map(c=><button key={c} onClick={()=>changeVariant(c,design)} className={"rounded-full border px-4 py-2 text-xs transition "+(color===c?"border-[#e21d48] bg-[#e21d48]/5 text-[#ba163c]":"border-[#24263b]/15 bg-white")}>{c}</button>)}</div></div>}
              {selected.sizes&&<div className="mt-4"><div className="flex items-center justify-between"><p className="text-xs font-bold uppercase tracking-[.12em]">Size</p><button type="button" onClick={()=>document.getElementById("size-chart")?.scrollIntoView({behavior:"smooth",block:"center"})} className="text-xs font-semibold text-[#e21d48] underline">Size guide</button></div><div className="mt-2 flex flex-wrap gap-2">{selected.sizes.map(s=><button key={s} onClick={()=>setSize(s)} className={"min-w-12 rounded-lg border px-3 py-2 text-xs font-bold "+(size===s?"border-[#24263b] bg-[#24263b] text-white":"border-[#24263b]/15 bg-white")}>{s}</button>)}</div></div>}
              {selected.bundlePricing?.enabled&&<div className="mt-5 rounded-xl bg-white p-3"><p className="text-xs font-bold uppercase tracking-[.12em]">Purchase option</p><div className="mt-2 grid grid-cols-2 gap-2"><button type="button" onClick={()=>{setUnitMode("single");setMix(Object.fromEntries((selected.designs||[]).map(d=>[d,0])));}} className={"rounded-lg border px-3 py-2 text-xs font-bold "+(unitMode==="single"?"border-[#e21d48] bg-[#e21d48]/5 text-[#ba163c]":"border-[#24263b]/15")}>Single · {money(selected.price)}</button><button type="button" onClick={()=>{setUnitMode("pack");setMix(Object.fromEntries((selected.designs||[]).map(d=>[d,0])));}} className={"rounded-lg border px-3 py-2 text-xs font-bold "+(unitMode==="pack"?"border-[#e21d48] bg-[#e21d48]/5 text-[#ba163c]":"border-[#24263b]/15")}>Pack of {selected.bundlePricing.packSize} · {money(selected.bundlePricing.packPrice||0)}</button></div><p className="mt-2 text-xs text-[#777b8b]">Bundle savings: {money(Math.max(0,selected.price*Number(selected.bundlePricing.packSize||0)-Number(selected.bundlePricing.packPrice||0)))}</p></div>}
              {(selected.packSize||(unitMode==="pack"&&selected.bundlePricing?.enabled))&&<div className="mt-5"><div className="flex items-center justify-between"><p className="text-xs font-bold uppercase tracking-[.12em]">Build your pack</p><span className="text-xs font-semibold text-[#e21d48]">{Object.values(mix).reduce((a,b)=>a+b,0)} / {unitMode==="pack"&&selected.bundlePricing?.enabled?selected.bundlePricing.packSize:selected.packSize}</span></div><p className="mt-1 text-xs text-[#777b8b]">Choose any mix of designs. Add exactly {unitMode==="pack"&&selected.bundlePricing?.enabled?selected.bundlePricing.packSize:selected.packSize} pieces.</p><div className="mt-3 grid grid-cols-1 gap-1.5">{selected.designs?.map(d=><div key={d} className="flex items-center justify-between rounded-xl bg-white px-3 py-2"><span className="text-xs">{d}</span><span className="flex items-center gap-3"><button aria-label={"Remove "+d} onClick={()=>setMixCount(d,-1,Number(unitMode==="pack"&&selected.bundlePricing?.enabled?selected.bundlePricing.packSize:selected.packSize))} className="grid h-7 w-7 place-items-center rounded-full border border-[#24263b]/15"><Minus size={12}/></button><b className="w-3 text-center text-xs">{mix[d]||0}</b><button aria-label={"Add "+d} onClick={()=>setMixCount(d,1,Number(unitMode==="pack"&&selected.bundlePricing?.enabled?selected.bundlePricing.packSize:selected.packSize))} className="grid h-7 w-7 place-items-center rounded-full bg-[#24263b] text-white"><Plus size={12}/></button></span></div>)}</div></div>}
              {(selected.sizeChart||selected.sizeChartUrl)&&<details id="size-chart" className="mt-4 rounded-xl border border-[#24263b]/10 bg-white p-3"><summary className="cursor-pointer text-xs font-bold">Size guide</summary>{selected.sizeChartUrl&&<a href={selected.sizeChartUrl} target="_blank" rel="noreferrer" className="mt-3 block text-xs font-semibold text-[#e21d48] underline">Open size chart image</a>}{selected.sizeChart&&<div className="mt-3 overflow-x-auto"><table className="w-full text-center text-[10px]"><thead><tr><th className="text-left">Measure</th>{selected.sizes?.map(s=><th key={s}>{s}</th>)}</tr></thead><tbody>{Object.entries(selected.sizeChart).map(([k,v])=><tr key={k} className="border-t border-[#24263b]/10"><th className="py-2 text-left">{k}</th>{v.map((n,i)=><td key={i}>{n}</td>)}</tr>)}</tbody></table></div>}</details>}
              <button onClick={addToCart} className="mt-auto flex items-center justify-center gap-2 rounded-full bg-[#e21d48] py-4 text-sm font-bold text-white transition hover:bg-[#c5163c] md:mt-6"><Plus size={17}/> {selected.inventoryTracked&&Number(selected.stockQuantity||0)===0?"Sold out":`Add to bag · ${money(unitMode==="pack"&&selected.bundlePricing?.enabled?Number(selected.bundlePricing.packPrice||0):selected.price)}`}</button>
            </div>
          </div>
        </motion.div>
      </motion.div>}
      {cartOpen&&<motion.div className="fixed inset-0 z-[60] flex justify-end bg-[#141625]/45 backdrop-blur-sm" initial={{opacity:0}} animate={{opacity:1}} exit={{opacity:0}} onClick={()=>{setCartOpen(false);setCheckoutOpen(false);setPaid(false);}}>
        <motion.aside role="dialog" aria-modal="true" aria-label="Shopping bag" onClick={e=>e.stopPropagation()} initial={{x:80,opacity:0}} animate={{x:0,opacity:1}} exit={{x:60,opacity:0}} className="flex h-full w-full max-w-lg flex-col bg-[#f8f8f4] shadow-2xl">
          <div className="flex items-center justify-between border-b border-[#24263b]/10 px-6 py-5"><div><p className="text-[10px] font-bold uppercase tracking-[.22em] text-[#e21d48]">Official collection</p><h2 className="mt-1 font-serif text-3xl">{paid?"You’re all set":checkoutOpen?"Delivery & payment":"Your bag"}</h2></div><button aria-label="Close bag" onClick={()=>{setCartOpen(false);setCheckoutOpen(false);setPaid(false);}} className="grid h-10 w-10 place-items-center rounded-full border border-[#24263b]/10"><X size={18}/></button></div>
          {paid?<div className="flex flex-1 flex-col items-center justify-center px-8 text-center"><span className="grid h-16 w-16 place-items-center rounded-full bg-emerald-100 text-emerald-700"><Check size={30}/></span><h3 className="mt-5 font-serif text-3xl">Thank you!</h3><p className="mt-2 text-sm leading-6 text-[#6d7181]">Your payment is verified. Your Hornbill Festival keepsakes are on their way to you.</p>{confirmedOrderId&&<a href={"/hornbill-merch-track/"+encodeURIComponent(confirmedOrderId)} className="mt-5 rounded-full border border-[#24263b]/15 px-5 py-3 text-sm font-semibold text-[#24263b]">Track your order</a>}<button onClick={()=>{setPaid(false);setCheckoutOpen(false);setCartOpen(false);}} className="mt-7 rounded-full bg-[#24263b] px-6 py-3 text-sm font-bold text-white">Continue exploring</button></div>:checkoutOpen?<div className="flex-1 overflow-y-auto px-6 py-5"><div className="mb-5 rounded-2xl bg-[#edf3f5] p-4"><p className="text-xs font-bold uppercase tracking-[.14em]">Delivery details</p><p className="mt-1 text-xs text-[#777b8b]">Free shipping across India · GST included in prices</p></div><div className="grid gap-3">{([["fullName","Full name"],["phone","Phone number"],["addressLine1","Address line"],["addressLine2","Address line 2 (optional)"],["city","City"],["state","State"],["postalCode","PIN code"]] as const).map(([key,label])=><label key={key} className="text-[11px] font-semibold text-[#616577]">{label}<input required={key!=="addressLine2"} value={address[key]} onChange={e=>setAddress(a=>({...a,[key]:e.target.value}))} className="mt-1 w-full rounded-xl border border-[#24263b]/15 bg-white px-3 py-3 text-sm text-[#24263b] outline-none focus:border-[#e21d48]"/></label>)}</div><div className="mt-6 border-t border-[#24263b]/10 pt-4"><div className="flex justify-between text-sm text-[#696d7d]"><span>Items ({itemCount})</span><span>{money(total)}</span></div><div className="mt-2 flex justify-between text-sm text-[#696d7d]"><span>Shipping</span><span className="font-semibold text-emerald-700">FREE</span></div><div className="mt-4 flex justify-between border-t border-[#24263b]/10 pt-4 text-lg font-bold"><span>Total</span><span>{money(total)}</span></div></div><button disabled={paying} onClick={payNow} className="mt-5 w-full rounded-full bg-[#e21d48] py-4 text-sm font-bold text-white disabled:opacity-60">{paying?"Opening secure checkout…":"Pay securely · "+money(total)}</button><button onClick={()=>setCheckoutOpen(false)} className="mt-3 w-full py-2 text-xs font-semibold text-[#777b8b]">Back to bag</button></div>:<>{cart.length?<div className="flex-1 overflow-y-auto px-6 py-4">{cart.map((line,i)=><div key={i} className="flex gap-4 border-b border-[#24263b]/10 py-4"><div className="relative h-24 w-20 shrink-0 overflow-hidden rounded-xl bg-[#dedbdd]"><Image src={line.image} alt={line.name} fill className="object-cover"/></div><div className="min-w-0 flex-1"><div className="flex justify-between gap-2"><div><h3 className="font-serif text-lg leading-tight">{line.name}</h3><p className="mt-1 text-[11px] text-[#777b8b]">{[line.unitMode==="pack"?"Pack of "+(Object.values(line.designMix||{}).reduce((a,b)=>a+b,0)):null,line.design,line.color,line.size].filter(Boolean).join(" · ")||Object.entries(line.designMix||{}).filter(([,n])=>n>0).map(([n,q])=>n+" × "+q).join(", ")}</p></div><b className="text-sm">{money(line.price*line.quantity)}</b></div><div className="mt-3 flex items-center gap-3"><button onClick={()=>updateQuantity(i,-1)} className="grid h-7 w-7 place-items-center rounded-full border border-[#24263b]/15"><Minus size={12}/></button><span className="text-xs font-bold">{line.quantity}</span><button onClick={()=>updateQuantity(i,1)} className="grid h-7 w-7 place-items-center rounded-full border border-[#24263b]/15"><Plus size={12}/></button><button onClick={()=>updateQuantity(i,-line.quantity)} className="ml-auto text-[11px] font-semibold text-[#e21d48]">Remove</button></div></div></div>)}</div>:<div className="flex flex-1 flex-col items-center justify-center px-8 text-center"><ShoppingBag className="text-[#b5b8c4]" size={38}/><p className="mt-4 font-serif text-2xl">A little room for something lovely.</p><button onClick={()=>{setCartOpen(false);document.getElementById("collection")?.scrollIntoView({behavior:"smooth"});}} className="mt-5 rounded-full bg-[#24263b] px-6 py-3 text-sm font-bold text-white">Browse pieces</button></div>}
          {cart.length>0&&<div className="border-t border-[#24263b]/10 px-6 py-5"><div className="mb-4 flex items-center justify-between text-sm text-[#696d7d]"><span>Shipping</span><span className="font-semibold text-emerald-700">Free across India</span></div><div className="mb-5 flex items-center justify-between text-lg font-bold"><span>Total</span><span>{money(total)}</span></div><button onClick={()=>setCheckoutOpen(true)} className="w-full rounded-full bg-[#e21d48] py-4 text-sm font-bold text-white transition hover:bg-[#c5163c]">Continue to delivery <ArrowRight className="ml-2 inline" size={16}/></button><p className="mt-3 text-center text-[10px] text-[#85899a]">Secure payment · GST included · Free India shipping</p></div>}</>}
        </motion.aside>
      </motion.div>}
    </AnimatePresence>
  </main>);
}
