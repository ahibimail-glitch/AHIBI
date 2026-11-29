"use client";

import { type FormEvent, useEffect, useMemo, useState } from "react";

const merchApiUrl=(path:string)=>"/api/hornbill-festival-merch/"+path;

type VariantMockup = { color:string; design:string; images:string[] };
type BundlePricing = { enabled:boolean; packSize:number|null; packPrice:number|null };
type Product = {
  id:string; sku:string; name:string; category:string; price:number; image:string; images?:string[];
  description:string; details:string[]; material?:string; gsm?:string; fitType?:string;
  colors?:string[]; sizes?:string[]; designs?:string[]; variantMockups?:VariantMockup[];
  sizeChart?:Record<string,string[]>; sizeChartUrl?:string; packSize?:number|null; packLabel?:string;
  bundlePricing?:BundlePricing; inventoryTracked?:boolean; stockQuantity?:number|null;
  active?:boolean; available?:boolean; featured?:boolean; displayOrder?:number;
};
type Catalog = { categories:string[]; categoryShowcase?:Record<string,string[]>; products:Product[] };
type Draft = {
  sku:string; name:string; category:string; price:string; image:string; imagesText:string;
  description:string; detailsText:string; material:string; gsm:string; fitType:string;
  colorsText:string; sizesText:string; designsText:string; variantMockups:VariantMockup[];
  sizeChartText:string; sizeChartUrl:string; packSize:string; packLabel:string;
  bundleEnabled:boolean; bundlePackSize:string; bundlePackPrice:string;
  inventoryTracked:boolean; stockQuantity:string; active:boolean; available:boolean;
  featured:boolean; displayOrder:string;
};
const emptyDraft=(category="") : Draft => ({
  sku:"",name:"",category,price:"",image:"",imagesText:"",description:"",detailsText:"",
  material:"",gsm:"",fitType:"",colorsText:"",sizesText:"",designsText:"",variantMockups:[],
  sizeChartText:"{}",sizeChartUrl:"",packSize:"",packLabel:"",bundleEnabled:false,
  bundlePackSize:"",bundlePackPrice:"",inventoryTracked:false,stockQuantity:"",
  active:true,available:true,featured:false,displayOrder:"0",
});
const csv=(value:string)=>value.split(",").map(x=>x.trim()).filter(Boolean);
const toDraft=(p:Product):Draft=>({
  sku:p.sku,name:p.name,category:p.category,price:String(p.price),image:p.image||"",
  imagesText:(p.images||[p.image]).filter(Boolean).join(", "),description:p.description||"",
  detailsText:(p.details||[]).join(", "),material:p.material||"",gsm:p.gsm||"",fitType:p.fitType||"",
  colorsText:(p.colors||[]).join(", "),sizesText:(p.sizes||[]).join(", "),designsText:(p.designs||[]).join(", "),
  variantMockups:(p.variantMockups||[]).map(v=>({...v,images:[...(v.images||[])]})),
  sizeChartText:JSON.stringify(p.sizeChart||{},null,2),sizeChartUrl:p.sizeChartUrl||"",
  packSize:p.packSize?String(p.packSize):"",packLabel:p.packLabel||"",
  bundleEnabled:p.bundlePricing?.enabled===true,bundlePackSize:p.bundlePricing?.packSize?String(p.bundlePricing.packSize):"",
  bundlePackPrice:p.bundlePricing?.packPrice?String(p.bundlePricing.packPrice):"",
  inventoryTracked:p.inventoryTracked===true,stockQuantity:p.inventoryTracked?String(p.stockQuantity??0):"",
  active:p.active!==false,available:p.available!==false,featured:p.featured===true,displayOrder:String(p.displayOrder||0),
});

export default function HornbillMerchManagerPage() {
  const [token,setToken]=useState("");
  const [username,setUsername]=useState("");
  const [password,setPassword]=useState("");
  const [catalog,setCatalog]=useState<Catalog>({categories:[],products:[]});
  const [draft,setDraft]=useState<Draft>(emptyDraft());
  const [editingSku,setEditingSku]=useState("");
  const [categoryInput,setCategoryInput]=useState("");
  const [message,setMessage]=useState("");
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);
  const [loaded,setLoaded]=useState(false);
  const [search,setSearch]=useState("");
  const [presets,setPresets]=useState<Product[]>([]);
  const [showcaseCategory,setShowcaseCategory]=useState("");
  const [showcaseUrl,setShowcaseUrl]=useState("");
  const [variantColor,setVariantColor]=useState("");
  const [variantDesign,setVariantDesign]=useState("");

  useEffect(()=>{const saved=sessionStorage.getItem("hornbill_merch_manager_token");if(saved)setToken(saved);},[]);
  useEffect(()=>{fetch("/hornbill-merch/catalog.json").then(r=>r.json()).then(data=>setPresets((data.products||[]).map((p:Product):Product=>({...p,images:p.images||[p.image],active:true,available:true,inventoryTracked:false,stockQuantity:null})))).catch(()=>{});},[]);

  async function loadCatalog(currentToken:string) {
    setError("");
    try {
      const response=await fetch(merchApiUrl("manager/catalog"),{headers:{Authorization:"Bearer "+currentToken}});
      const payload=await response.json();
      if(!response.ok||!payload?.success)throw new Error(payload?.message||"Could not load the merch catalogue.");
      setCatalog({categories:payload.data.categories||[],categoryShowcase:payload.data.categoryShowcase||{},products:payload.data.products||[]});
      setLoaded(true);
    } catch(e:any) {
      setError(e.message||"Could not load the merch catalogue.");
      if(e.message?.toLowerCase().includes("session")||e.message?.toLowerCase().includes("sign in")){sessionStorage.removeItem("hornbill_merch_manager_token");setToken("");}
    }
  }

  useEffect(()=>{if(token&&!loaded)loadCatalog(token);},[token,loaded]);
  useEffect(()=>{if(catalog.categories.length&&!showcaseCategory)setShowcaseCategory(catalog.categories[0]);},[catalog.categories,showcaseCategory]);

  async function signIn(e:FormEvent) {
    e.preventDefault();setBusy(true);setError("");
    try {
      const response=await fetch(merchApiUrl("manager/login"),{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({username,password})});
      const payload=await response.json();
      if(!response.ok||!payload?.success)throw new Error(payload?.message||"Sign-in failed.");
      sessionStorage.setItem("hornbill_merch_manager_token",payload.data.token);
      setToken(payload.data.token);setPassword("");setLoaded(false);
    } catch(e:any){setError(e.message||"Sign-in failed.");}
    finally{setBusy(false);}
  }

  async function persist(nextCategories:string[],nextProducts:Product[],nextShowcase:Record<string,string[]> = catalog.categoryShowcase||{}) {
    setBusy(true);setError("");setMessage("");
    try {
      const response=await fetch(merchApiUrl("manager/catalog"),{
        method:"PUT",headers:{"Content-Type":"application/json",Authorization:"Bearer "+token},
        body:JSON.stringify({categories:nextCategories,categoryShowcase:nextShowcase,products:nextProducts}),
      });
      const payload=await response.json();
      if(!response.ok||!payload?.success)throw new Error(payload?.message||"Could not save changes.");
      setCatalog({categories:payload.data.categories||nextCategories,categoryShowcase:payload.data.categoryShowcase||nextShowcase,products:payload.data.products||nextProducts});
      setMessage("Saved. Storefront changes are live.");
      return true;
    } catch(e:any){setError(e.message||"Could not save changes.");return false;}
    finally{setBusy(false);}
  }

  async function saveProduct(e:FormEvent) {
    e.preventDefault();setError("");setMessage("");
    if(!draft.category||!catalog.categories.includes(draft.category)){setError("Choose a valid category.");return;}
    let sizeChart:Record<string,string[]>;
    try{sizeChart=JSON.parse(draft.sizeChartText||"{}");if(!sizeChart||Array.isArray(sizeChart)||typeof sizeChart!=="object")throw new Error();}
    catch{setError("Size guide must be valid JSON, for example { \"Chest\": [\"38\", \"40\"] }.");return;}
    const sku=draft.sku.trim().toUpperCase();
    if(!sku||!draft.name.trim()||Number(draft.price)<1){setError("SKU, product name, and a price greater than zero are required.");return;}
    const duplicate=catalog.products.some(p=>p.sku.toUpperCase()===sku&&p.sku!==editingSku);
    if(duplicate){setError("That SKU is already used by another product.");return;}
    const image=draft.image.trim()||csv(draft.imagesText)[0]||"";
    const images=[...new Set([image,...csv(draft.imagesText)].filter(Boolean))];
    if(!image){setError("Add a main product image URL or upload an image.");return;}
    const stockQuantity=draft.inventoryTracked?Number(draft.stockQuantity):null;
    if(draft.inventoryTracked&&(!Number.isInteger(stockQuantity)||stockQuantity!<0)){setError("Enter a valid stock count (zero is allowed for sold out).");return;}
    if(draft.bundleEnabled){
      const packSize=Number(draft.bundlePackSize),packPrice=Number(draft.bundlePackPrice);
      if(!Number.isInteger(packSize)||packSize<2||!Number.isInteger(packPrice)||packPrice<1||packPrice>=Number(draft.price)*packSize){setError("Bundle price must be lower than the total price of its items, with a pack size of at least 2.");return;}
    }
    const next:Product={
      id:editingSku?catalog.products.find(p=>p.sku===editingSku)?.id||sku:sku,
      sku,name:draft.name.trim(),category:draft.category,price:Number(draft.price),image,
      images:images.length?images:[image],description:draft.description.trim(),details:csv(draft.detailsText),
      material:draft.material.trim(),gsm:draft.gsm.trim(),fitType:draft.fitType.trim(),
      colors:csv(draft.colorsText),sizes:csv(draft.sizesText),designs:csv(draft.designsText),variantMockups:draft.variantMockups,
      sizeChart,sizeChartUrl:draft.sizeChartUrl.trim(),packSize:draft.packSize?Number(draft.packSize):null,packLabel:draft.packLabel.trim(),
      bundlePricing:{enabled:draft.bundleEnabled,packSize:draft.bundleEnabled?Number(draft.bundlePackSize):null,packPrice:draft.bundleEnabled?Number(draft.bundlePackPrice):null},
      inventoryTracked:draft.inventoryTracked,stockQuantity,
      active:draft.active,available:draft.available,featured:draft.featured,displayOrder:Number(draft.displayOrder)||0,
    };
    const nextProducts=editingSku?catalog.products.map(p=>p.sku===editingSku?next:p):[...catalog.products,next];
    const ok=await persist(catalog.categories,nextProducts);
    if(ok){setEditingSku("");setDraft(emptyDraft(catalog.categories[0]||""));setMessage("Product saved and published settings updated.");}
  }

  async function toggleProduct(product:Product,key:"active"|"available"|"featured") {
    const nextProducts=catalog.products.map(p=>p.sku===product.sku?{...p,[key]:!(p[key]!==false)}:p);
    await persist(catalog.categories,nextProducts);
  }

  async function addCategory() {
    const name=categoryInput.trim();
    if(!name)return;
    if(catalog.categories.some(c=>c.toLowerCase()===name.toLowerCase())){setError("That category already exists.");return;}
    const next=[...catalog.categories,name];
    if(await persist(next,catalog.products)){setCategoryInput("");if(!draft.category)setDraft({...draft,category:name});}
  }

  async function moveCategory(index:number,delta:number) {
    const target=index+delta;if(target<0||target>=catalog.categories.length)return;
    const next=[...catalog.categories];[next[index],next[target]]=[next[target],next[index]];
    await persist(next,catalog.products);
  }

  async function removeCategory(name:string) {
    if(catalog.products.some(p=>p.category===name)){setError("Move or archive this category’s products before removing it.");return;}
    if(catalog.categories.length<=1){setError("At least one category must remain.");return;}
    await persist(catalog.categories.filter(c=>c!==name),catalog.products);
  }
  
  async function syncPresets() {
    const existing=new Set(catalog.products.map(p=>p.sku.toUpperCase()));
    const additions=presets.filter(p=>!existing.has(p.sku.toUpperCase())).map((p:Product,index:number):Product=>({
      ...p,id:p.id||p.sku,images:p.images||[p.image],inventoryTracked:false,stockQuantity:null,
      active:true,available:true,featured:false,displayOrder:catalog.products.length+index,
    }));
    if(!additions.length){setMessage("All official products are already in your catalogue.");return;}
    const categories=[...new Set([...catalog.categories,...presets.map(p=>p.category).filter(Boolean)])];
    if(await persist(categories,[...catalog.products,...additions]))setMessage(additions.length+" official products added. Review their stock and publish status before sharing the store.");
  }

  function usePreset(product:Product) {
    const existing=catalog.products.find(p=>p.sku.toUpperCase()===product.sku.toUpperCase());
    if(existing){setEditingSku(existing.sku);setDraft(toDraft(existing));}
    else {setEditingSku("");setDraft({...toDraft(product),active:false,inventoryTracked:false,stockQuantity:""});}
    setError("");setMessage("");window.scrollTo({top:0,behavior:"smooth"});
  }

  async function addShowcaseUrl() {
    const url=showcaseUrl.trim();
    if(!showcaseCategory||!url)return;
    if(!/^https:\/\//i.test(url)&&!(url.startsWith("/")&&!url.startsWith("//"))){setError("Use a secure image URL.");return;}
    const current=catalog.categoryShowcase||{};
    const next={...current,[showcaseCategory]:[...new Set([...(current[showcaseCategory]||[]),url])].slice(0,30)};
    if(await persist(catalog.categories,catalog.products,next))setShowcaseUrl("");
  }

  async function uploadShowcaseImages(fileList?:FileList|null) {
    const files=Array.from(fileList||[]);
    if(!files.length||!showcaseCategory)return;
    setBusy(true);setError("");setMessage("");
    try {
      const uploaded:string[]=[];
      for(const file of files){
        const form=new FormData();form.append("photo",file);
        const response=await fetch(merchApiUrl("manager/upload"),{method:"POST",headers:{Authorization:"Bearer "+token},body:form});
        const payload=await response.json();
        if(!response.ok||!payload?.success)throw new Error(payload?.message||"Showcase image upload failed.");
        uploaded.push(payload.data.url);
      }
      const current=catalog.categoryShowcase||{};
      const next={...current,[showcaseCategory]:[...new Set([...(current[showcaseCategory]||[]),...uploaded])].slice(0,30)};
      await persist(catalog.categories,catalog.products,next);
    } catch(e:any){setError(e.message||"Showcase image upload failed.");}
    finally{setBusy(false);}
  }

  async function removeShowcaseImage(url:string) {
    const current=catalog.categoryShowcase||{};
    const next={...current,[showcaseCategory]:(current[showcaseCategory]||[]).filter(image=>image!==url)};
    await persist(catalog.categories,catalog.products,next);
  }

  async function uploadSizeChart(file?:File) {
    if(!file)return;
    setBusy(true);setError("");setMessage("");
    try {
      const form=new FormData();form.append("photo",file);
      const response=await fetch(merchApiUrl("manager/upload"),{method:"POST",headers:{Authorization:"Bearer "+token},body:form});
      const payload=await response.json();
      if(!response.ok||!payload?.success)throw new Error(payload?.message||"Size chart upload failed.");
      setDraft(current=>({...current,sizeChartUrl:payload.data.url}));
      setMessage("Size chart uploaded. Save the product to publish it.");
    }catch(e:any){setError(e.message||"Size chart upload failed.");}
    finally{setBusy(false);}
  }

  async function uploadVariantImages(fileList?:FileList|null) {
    const files=Array.from(fileList||[]);
    if(!files.length)return;
    if(!variantColor&&!variantDesign){setError("Choose a colour or design before adding a mockup.");return;}
    setBusy(true);setError("");setMessage("");
    try{
      const uploaded:string[]=[];
      for(const file of files){
        const form=new FormData();form.append("photo",file);
        const response=await fetch(merchApiUrl("manager/upload"),{method:"POST",headers:{Authorization:"Bearer "+token},body:form});
        const payload=await response.json();
        if(!response.ok||!payload?.success)throw new Error(payload?.message||"Mockup upload failed.");
        uploaded.push(payload.data.url);
      }
      setDraft(current=>{
        const rows=[...(current.variantMockups||[])];
        const index=rows.findIndex(row=>row.color===variantColor&&row.design===variantDesign);
        if(index<0)rows.push({color:variantColor,design:variantDesign,images:uploaded});
        else rows[index]={...rows[index],images:[...new Set([...rows[index].images,...uploaded])].slice(0,30)};
        return {...current,variantMockups:rows};
      });
      setMessage("Variant mockups uploaded. Save the product to publish them.");
    }catch(e:any){setError(e.message||"Mockup upload failed.");}
    finally{setBusy(false);}
  }

  function removeVariantImage(color:string,design:string,url:string){
    setDraft(current=>({...current,variantMockups:(current.variantMockups||[]).map(row=>row.color===color&&row.design===design?{...row,images:row.images.filter(image=>image!==url)}:row).filter(row=>row.images.length)}));
  }

  async function uploadImages(fileList?:FileList|null) {
    const files=Array.from(fileList||[]);
    if(!files.length)return;
    setBusy(true);setError("");setMessage("");
    const uploaded:string[]=[];
    let uploadError="";
    try {
      for(const file of files) {
        const form=new FormData();form.append("photo",file);
        const response=await fetch(merchApiUrl("manager/upload"),{method:"POST",headers:{Authorization:"Bearer "+token},body:form});
        const payload=await response.json();
        if(!response.ok||!payload?.success)throw new Error(payload?.message||"Image upload failed.");
        if(payload.data?.url)uploaded.push(payload.data.url);
      }
    } catch(e:any) {
      uploadError=e.message||"Image upload failed.";
    } finally {
      if(uploaded.length) {
        setDraft(current=>{
          const existing=[...new Set([current.image,...csv(current.imagesText)].filter(Boolean))];
          const images=[...new Set([...existing,...uploaded])].slice(0,30);
          return {...current,image:current.image||images[0]||"",imagesText:images.filter(url=>url!==(current.image||images[0])).join(", ")};
        });
        setMessage(uploaded.length===1?"Photo uploaded. Save the product to publish it.":uploaded.length+" photos uploaded. Save the product to publish them.");
      }
      if(uploadError)setError(uploadError);
      setBusy(false);
    }
  }

  function removeImage(url:string) {
    const images=[...new Set([draft.image,...csv(draft.imagesText)].filter(Boolean))].filter(image=>image!==url);
    setDraft(current=>({...current,image:images[0]||"",imagesText:images.slice(1).join(", ")}));
  }

  function setMainImage(url:string) {
    const images=[...new Set([draft.image,...csv(draft.imagesText)].filter(Boolean))];
    setDraft(current=>({...current,image:url,imagesText:images.filter(image=>image!==url).join(", ")}));
  }

  function editProduct(product:Product){setEditingSku(product.sku);setDraft(toDraft(product));setError("");setMessage("");window.scrollTo({top:0,behavior:"smooth"});}
  function signOut(){sessionStorage.removeItem("hornbill_merch_manager_token");setToken("");setLoaded(false);setCatalog({categories:[],products:[]});}

  const visibleProducts=useMemo(()=>catalog.products.filter(p=>!search||p.name.toLowerCase().includes(search.toLowerCase())||p.sku.toLowerCase().includes(search.toLowerCase())),[catalog.products,search]);

  if(!token)return <main className="grid min-h-screen place-items-center bg-[#edf3f5] p-5 text-[#24263b]"><form onSubmit={signIn} className="w-full max-w-md rounded-3xl bg-white p-8 shadow-xl"><p className="text-xs font-bold uppercase tracking-[.2em] text-[#e21d48]">Ahibi · Official store</p><h1 className="mt-2 font-serif text-3xl">Hornbill merch dashboard</h1><p className="mt-2 text-sm text-slate-500">Sign in with the organiser account provided by Ahibi.</p>{error&&<p role="alert" className="mt-4 rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}<label className="mt-6 block text-sm font-semibold">Username<input value={username} onChange={e=>setUsername(e.target.value)} autoComplete="username" required className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-3"/></label><label className="mt-4 block text-sm font-semibold">Password<input type="password" value={password} onChange={e=>setPassword(e.target.value)} autoComplete="current-password" required className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-3"/></label><button disabled={busy} className="mt-6 w-full rounded-xl bg-[#24263b] px-4 py-3 font-bold text-white disabled:opacity-50">{busy?"Signing in…":"Sign in"}</button></form></main>;

  if(!loaded)return <main className="grid min-h-screen place-items-center bg-[#edf3f5] text-[#24263b]">{error||"Loading merch dashboard…"}</main>;

  return <main className="min-h-screen bg-[#edf3f5] px-4 py-6 text-[#24263b] md:px-8">
    <div className="mx-auto max-w-7xl">
      <header className="flex flex-wrap items-center justify-between gap-4"><div><p className="text-xs font-bold uppercase tracking-[.2em] text-[#e21d48]">Hornbill Festival · Official Merch</p><h1 className="mt-1 font-serif text-4xl">Store manager</h1><p className="mt-1 text-sm text-slate-500">Changes publish to the store immediately after saving.</p></div><div className="flex flex-wrap gap-2"><a href="/hornbill-merch-admin/orders" className="rounded-full border border-slate-300 bg-white px-4 py-2 text-sm font-semibold">View orders</a><a href="/hornbill-merch-store" target="_blank" rel="noreferrer" className="rounded-full border border-slate-300 bg-white px-4 py-2 text-sm font-semibold">Live store ↗</a><button onClick={signOut} className="rounded-full border border-slate-300 bg-white px-4 py-2 text-sm font-semibold">Sign out</button></div></header>
      {error&&<p role="alert" className="mt-5 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</p>}{message&&<p role="status" className="mt-5 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{message}</p>}
      <div className="mt-7 grid gap-6 lg:grid-cols-[minmax(0,1.25fr)_minmax(360px,.75fr)]">
        <section className="space-y-5">
          <div className="rounded-2xl bg-white p-5 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-xl font-bold">Official product presets</h2><p className="mt-1 text-sm text-slate-500">Start with festival product details, then add the vendor’s price, photos and stock.</p></div><button onClick={()=>void syncPresets()} disabled={busy||!presets.length} className="rounded-lg bg-[#e21d48] px-4 py-2 text-sm font-bold text-white disabled:opacity-40">Sync all {presets.length} official products</button></div>
            <div className="mt-4 flex flex-wrap gap-2">{presets.map(p=><button key={p.sku} onClick={()=>usePreset(p)} className="rounded-full border border-slate-200 px-3 py-2 text-xs font-semibold hover:border-[#e21d48]">+ {p.name} ({p.sku})</button>)}</div>
          </div>
          <div className="rounded-2xl bg-white p-5 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-xl font-bold">Category showcase gallery</h2><p className="mt-1 text-sm text-slate-500">Add at least 3 highlight photos for each category to create storefront banners.</p></div><select value={showcaseCategory} onChange={e=>setShowcaseCategory(e.target.value)} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm">{catalog.categories.map(c=><option key={c}>{c}</option>)}</select></div>
            <div className="mt-3 flex flex-wrap gap-2"><input value={showcaseUrl} onChange={e=>setShowcaseUrl(e.target.value)} placeholder="Secure image URL" className="min-w-0 flex-1 rounded-lg border border-slate-200 px-3 py-2 text-sm"/><button onClick={()=>void addShowcaseUrl()} disabled={busy||!showcaseUrl.trim()} className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold">Add image URL</button><label className="cursor-pointer rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white">Upload photos<input type="file" multiple accept="image/*" className="hidden" onChange={e=>{void uploadShowcaseImages(e.target.files);e.currentTarget.value="";}}/></label></div>
            <div className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-6">{(catalog.categoryShowcase?.[showcaseCategory]||[]).map((url,index)=><div key={url} className="relative"><img src={url} alt={showcaseCategory+" highlight "+(index+1)} className="aspect-square w-full rounded-lg object-cover"/><button type="button" onClick={()=>void removeShowcaseImage(url)} aria-label="Remove showcase photo" className="absolute right-1 top-1 rounded-full bg-white px-2 py-1 text-rose-600">×</button></div>)}</div>
            {(catalog.categoryShowcase?.[showcaseCategory]||[]).length<3&&<p className="mt-2 text-xs text-amber-700">Add {3-(catalog.categoryShowcase?.[showcaseCategory]||[]).length} more photo(s) for a complete showcase.</p>}
          </div>
          <div className="rounded-2xl bg-white p-5 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="text-xl font-bold">Categories</h2><div className="flex gap-2"><input value={categoryInput} onChange={e=>setCategoryInput(e.target.value)} maxLength={50} placeholder="New category" className="min-w-0 rounded-lg border border-slate-200 px-3 py-2 text-sm"/><button onClick={addCategory} disabled={busy||!categoryInput.trim()} className="rounded-lg bg-[#24263b] px-4 py-2 text-sm font-bold text-white disabled:opacity-40">Add</button></div></div>
            <div className="mt-4 flex flex-wrap gap-2">{catalog.categories.map((category,index)=><div key={category} className="flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 pl-3 pr-1 py-1 text-sm"><span>{category}</span><button onClick={()=>moveCategory(index,-1)} title="Move earlier" className="px-1 text-slate-500">↑</button><button onClick={()=>moveCategory(index,1)} title="Move later" className="px-1 text-slate-500">↓</button><button onClick={()=>removeCategory(category)} title="Remove category" className="ml-1 rounded-full px-2 text-rose-600 hover:bg-rose-50">×</button></div>)}</div>
          </div>
          <div className="rounded-2xl bg-white p-5 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="text-xl font-bold">Products <span className="text-sm font-normal text-slate-400">({catalog.products.length})</span></h2><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search products or SKU" className="rounded-lg border border-slate-200 px-3 py-2 text-sm"/></div>
            <div className="mt-4 divide-y divide-slate-100">{visibleProducts.map(product=><div key={product.sku} className="flex flex-wrap items-center gap-3 py-3">
              <img src={product.image} alt="" className="h-14 w-14 rounded-lg bg-slate-100 object-cover"/>
              <div className="min-w-[140px] flex-1"><p className="font-semibold">{product.name}</p><p className="text-xs text-slate-500">{product.sku} · {product.category} · ₹{product.price}</p><p className="text-xs text-slate-400">{product.active===false?"Archived":product.available===false?"Unavailable":"Published"}{product.inventoryTracked?" · Stock "+(product.stockQuantity??0):" · Stock untracked"}{product.featured?" · Featured":""}</p></div>
              <button onClick={()=>editProduct(product)} className="rounded-lg border border-slate-200 px-3 py-2 text-sm font-semibold">Edit</button>
              <button onClick={()=>toggleProduct(product,"available")} disabled={busy||product.active===false} className="rounded-lg border border-slate-200 px-3 py-2 text-sm">{product.available===false?"Make available":"Mark unavailable"}</button>
              <button onClick={()=>toggleProduct(product,"featured")} disabled={busy} className="rounded-lg border border-slate-200 px-3 py-2 text-sm">{product.featured?"Unfeature":"Feature"}</button>
              <button onClick={()=>toggleProduct(product,"active")} disabled={busy} className="rounded-lg border border-rose-200 px-3 py-2 text-sm text-rose-700">{product.active===false?"Restore":"Archive"}</button>
            </div>)}{!visibleProducts.length&&<p className="py-6 text-sm text-slate-500">No products found.</p>}</div>
          </div>
        </section>
        <form onSubmit={saveProduct} className="h-fit space-y-4 rounded-2xl bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between"><h2 className="text-xl font-bold">{editingSku?"Edit product":"Add product"}</h2>{editingSku&&<button type="button" onClick={()=>{setEditingSku("");setDraft(emptyDraft(catalog.categories[0]||""));}} className="text-sm text-[#e21d48]">Cancel</button>}</div>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-xs font-bold uppercase tracking-wide">SKU<input required value={draft.sku} onChange={e=>setDraft({...draft,sku:e.target.value})} readOnly={!!editingSku} maxLength={48} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-normal normal-case tracking-normal read-only:bg-slate-100"/></label>
            <label className="text-xs font-bold uppercase tracking-wide">Price (₹)<input required type="number" min="1" step="1" value={draft.price} onChange={e=>setDraft({...draft,price:e.target.value})} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-normal normal-case tracking-normal"/></label>
          </div>
          <label className="block text-xs font-bold uppercase tracking-wide">Product name<input required value={draft.name} onChange={e=>setDraft({...draft,name:e.target.value})} maxLength={120} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-normal normal-case tracking-normal"/></label>
          <label className="block text-xs font-bold uppercase tracking-wide">Category<select value={draft.category} onChange={e=>setDraft({...draft,category:e.target.value})} required className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-normal normal-case tracking-normal">{catalog.categories.map(c=><option key={c} value={c}>{c}</option>)}</select></label>
          <label className="block text-xs font-bold uppercase tracking-wide">Main image URL<input value={draft.image} onChange={e=>setDraft({...draft,image:e.target.value})} placeholder="https://…" className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-normal normal-case tracking-normal"/></label>
          <label className="block text-sm font-semibold">Upload product photos<input type="file" multiple accept="image/png,image/jpeg,image/webp,image/gif" onChange={e=>{void uploadImages(e.target.files);e.currentTarget.value="";}} className="mt-1 block w-full text-xs"/></label>
          <p className="text-xs text-slate-500">Select several photos at once (up to 30 per product). The first photo is used on the store card. Shoppers can open the product to browse the full gallery.</p>
          <label className="block text-xs font-bold uppercase tracking-wide">Photo URLs (comma separated)<input value={draft.imagesText} onChange={e=>setDraft({...draft,imagesText:e.target.value})} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-normal normal-case tracking-normal"/></label>
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">{[...new Set([draft.image,...csv(draft.imagesText)].filter(Boolean))].map((url,index)=><div key={url} className="relative overflow-hidden rounded-xl border border-slate-200 bg-slate-50">
            <img src={url} alt={"Product photo "+(index+1)} className="aspect-square w-full object-cover"/>
            <div className="flex items-center justify-between gap-1 p-1.5"><button type="button" onClick={()=>setMainImage(url)} className="truncate text-[10px] font-semibold text-slate-700">{url===draft.image?"Main photo":"Set as main"}</button><button type="button" onClick={()=>removeImage(url)} aria-label={"Remove photo "+(index+1)} className="shrink-0 rounded-full px-2 text-rose-600 hover:bg-rose-50">×</button></div>
          </div>)}</div>
          <label className="block text-xs font-bold uppercase tracking-wide">Short description<textarea value={draft.description} onChange={e=>setDraft({...draft,description:e.target.value})} rows={3} maxLength={2000} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-normal normal-case tracking-normal"/></label>
          <div className="grid gap-3 sm:grid-cols-3"><label className="text-xs font-bold uppercase tracking-wide">Fabric / material<input value={draft.material} onChange={e=>setDraft({...draft,material:e.target.value})} placeholder="100% cotton, bio-wash" className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-normal normal-case tracking-normal"/></label><label className="text-xs font-bold uppercase tracking-wide">GSM / specs<input value={draft.gsm} onChange={e=>setDraft({...draft,gsm:e.target.value})} placeholder="180 GSM" className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-normal normal-case tracking-normal"/></label><label className="text-xs font-bold uppercase tracking-wide">Fit type<input value={draft.fitType} onChange={e=>setDraft({...draft,fitType:e.target.value})} placeholder="Regular, round neck" className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-normal normal-case tracking-normal"/></label></div>
          <label className="block text-xs font-bold uppercase tracking-wide">Product specifications (comma separated)<textarea value={draft.detailsText} onChange={e=>setDraft({...draft,detailsText:e.target.value})} rows={2} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-normal normal-case tracking-normal" placeholder="180 GSM, 100% cotton, bio-washed"/></label>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-xs font-bold uppercase tracking-wide">Colors (comma separated)<input value={draft.colorsText} onChange={e=>setDraft({...draft,colorsText:e.target.value})} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-normal normal-case tracking-normal" placeholder="Black, White"/></label>
            <label className="text-xs font-bold uppercase tracking-wide">Sizes (comma separated)<input value={draft.sizesText} onChange={e=>setDraft({...draft,sizesText:e.target.value})} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-normal normal-case tracking-normal" placeholder="S, M, L, XL"/></label>
          </div>
          <label className="block text-xs font-bold uppercase tracking-wide">Designs (comma separated)<input value={draft.designsText} onChange={e=>setDraft({...draft,designsText:e.target.value})} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-normal normal-case tracking-normal"/></label>
          <div className="grid gap-3 sm:grid-cols-2"><label className="text-xs font-bold uppercase tracking-wide">Inventory stock<input type="number" min="0" value={draft.stockQuantity} disabled={!draft.inventoryTracked} onChange={e=>setDraft({...draft,stockQuantity:e.target.value})} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-normal normal-case tracking-normal disabled:bg-slate-100"/></label><label className="flex items-center gap-2 self-end pb-2 text-sm"><input type="checkbox" checked={draft.inventoryTracked} onChange={e=>setDraft({...draft,inventoryTracked:e.target.checked,stockQuantity:e.target.checked?(draft.stockQuantity||"0"):""})}/> Track stock</label></div>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-xs font-bold uppercase tracking-wide">Pack quantity<input type="number" min="1" max="100" value={draft.packSize} onChange={e=>setDraft({...draft,packSize:e.target.value})} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-normal normal-case tracking-normal"/></label>
            <label className="text-xs font-bold uppercase tracking-wide">Pack label<input value={draft.packLabel} onChange={e=>setDraft({...draft,packLabel:e.target.value})} maxLength={120} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-normal normal-case tracking-normal"/></label>
          </div>
          <div className="grid gap-3 sm:grid-cols-2"><label className="text-xs font-bold uppercase tracking-wide">Discounted bundle pack size<input type="number" min="2" max="100" value={draft.bundlePackSize} disabled={!draft.bundleEnabled} onChange={e=>setDraft({...draft,bundlePackSize:e.target.value})} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-normal normal-case tracking-normal disabled:bg-slate-100"/></label><label className="text-xs font-bold uppercase tracking-wide">Bundle price (₹)<input type="number" min="1" value={draft.bundlePackPrice} disabled={!draft.bundleEnabled} onChange={e=>setDraft({...draft,bundlePackPrice:e.target.value})} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-normal normal-case tracking-normal disabled:bg-slate-100"/></label></div>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={draft.bundleEnabled} onChange={e=>setDraft({...draft,bundleEnabled:e.target.checked})}/> Offer a discounted multi-item bundle</label>
          <label className="block text-xs font-bold uppercase tracking-wide">Size chart image or URL<input value={draft.sizeChartUrl} onChange={e=>setDraft({...draft,sizeChartUrl:e.target.value})} placeholder="https://…" className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-normal normal-case tracking-normal"/></label><label className="block text-sm font-semibold">Upload size chart<input type="file" accept="image/*" onChange={e=>{void uploadSizeChart(e.target.files?.[0]);e.currentTarget.value="";}} className="mt-1 block w-full text-xs"/></label>
          <label className="block text-xs font-bold uppercase tracking-wide">Size guide (JSON)<textarea value={draft.sizeChartText} onChange={e=>setDraft({...draft,sizeChartText:e.target.value})} rows={5} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs normal-case tracking-normal" placeholder='{"Chest":["38","40"],"Length":["26","27"]}'/></label>
          <div className="space-y-2 rounded-xl border border-slate-200 p-3"><p className="text-sm font-bold">Colour/design mockup photos</p><div className="grid gap-2 sm:grid-cols-2"><select value={variantColor} onChange={e=>setVariantColor(e.target.value)} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"><option value="">Any colour</option>{csv(draft.colorsText).map(c=><option key={c}>{c}</option>)}</select><select value={variantDesign} onChange={e=>setVariantDesign(e.target.value)} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"><option value="">Any design</option>{csv(draft.designsText).map(d=><option key={d}>{d}</option>)}</select></div><label className="block text-sm font-semibold">Upload combination mockups (multiple photos allowed)<input type="file" multiple accept="image/*" onChange={e=>{void uploadVariantImages(e.target.files);e.currentTarget.value="";}} className="mt-1 block w-full text-xs"/></label>{draft.variantMockups.map(row=><div key={row.color+"|"+row.design} className="border-t pt-2"><p className="text-xs font-semibold">{row.color||"Any colour"} · {row.design||"Any design"}</p><div className="grid grid-cols-4 gap-2">{row.images.map(url=><div key={url} className="relative"><img src={url} alt="Variant mockup" className="aspect-square w-full rounded object-cover"/><button type="button" onClick={()=>removeVariantImage(row.color,row.design,url)} className="absolute right-0 top-0 rounded bg-white px-1 text-rose-600">×</button></div>)}</div></div>)}</div>
          <label className="block text-xs font-bold uppercase tracking-wide">Store display order<input type="number" min="0" value={draft.displayOrder} onChange={e=>setDraft({...draft,displayOrder:e.target.value})} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-normal normal-case tracking-normal"/></label>
          <div className="grid gap-2 sm:grid-cols-3">
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={draft.active} onChange={e=>setDraft({...draft,active:e.target.checked})}/> Published</label>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={draft.available} onChange={e=>setDraft({...draft,available:e.target.checked})}/> Available to buy</label>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={draft.featured} onChange={e=>setDraft({...draft,featured:e.target.checked})}/> Featured</label>
          </div>
          <button disabled={busy} className="w-full rounded-xl bg-[#e21d48] px-5 py-3 font-bold text-white disabled:opacity-50">{busy?"Saving…":editingSku?"Save product":"Add product"}</button>
        </form>
      </div>
      <p className="mx-auto mt-8 max-w-7xl text-xs text-slate-500">Prices are stored in INR and validated by the server during checkout. Product images are uploaded to Ahibi’s image storage.</p>
    </div>
  </main>;
}
