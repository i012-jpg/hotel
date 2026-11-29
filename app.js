const DEFAULT_MENU = [
  {id:"paneer-tikka",name:"Paneer Tikka",description:"Smoky paneer, mint chutney & a squeeze of lime.",price:289,category:"Starters",emoji:"🧀",color:"#f2e7d8",veg:true},
  {id:"crispy-corn",name:"Crispy Corn",description:"Golden sweet corn tossed with house spices.",price:199,category:"Starters",emoji:"🌽",color:"#f4ebcb",veg:true},
  {id:"chicken-tikka",name:"Chicken Tikka",description:"Tandoor-charred chicken with our signature masala.",price:329,category:"Starters",emoji:"🍗",color:"#f0ddd2",veg:false},
  {id:"butter-chicken",name:"Butter Chicken Thali",description:"Creamy tomato gravy, naan, rice & a little love.",price:399,category:"Main course",emoji:"🍛",color:"#f3dfd0",veg:false},
  {id:"dal-makhani",name:"Dal Makhani",description:"Slow-cooked overnight, finished with a touch of cream.",price:289,category:"Main course",emoji:"🥘",color:"#e8e2d5",veg:true},
  {id:"paneer-lababadar",name:"Paneer Lababdar",description:"Soft paneer in a rich, silky tomato gravy.",price:319,category:"Main course",emoji:"🍲",color:"#eedfd3",veg:true},
  {id:"garlic-naan",name:"Garlic Naan",description:"Tandoor-baked, brushed with butter & garlic.",price:69,category:"Breads & rice",emoji:"🫓",color:"#eee8d8",veg:true},
  {id:"jeera-rice",name:"Jeera Rice",description:"Fluffy basmati rice with toasted cumin.",price:149,category:"Breads & rice",emoji:"🍚",color:"#eeeeda",veg:true},
  {id:"gulab-jamun",name:"Gulab Jamun",description:"Warm, soft & soaked in fragrant sugar syrup.",price:129,category:"Desserts",emoji:"🍮",color:"#f0dfd5",veg:true},
  {id:"lassi",name:"Mango Lassi",description:"Chilled creamy yogurt blended with ripe mango.",price:119,category:"Drinks",emoji:"🥭",color:"#f4e8cc",veg:true}
];
const STORAGE_KEY = "mehfil-hotel-app-v1";
const ORDER_TRACKING_STORAGE_KEY = "hotel-order-tracking-v1";
const CUSTOMER_ORDER_HISTORY_STORAGE_KEY = "hotel-customer-order-history-v1";
const MAX_CUSTOMER_ORDER_HISTORY = 20;
const DEFAULT_HOTEL_NAME = "I.M HOTEL";
const DEFAULT_HOTEL_SETTINGS = {name:DEFAULT_HOTEL_NAME,opens_at:"09:00:00",closes_at:"23:00:00",accepting_orders:true,upi_id:"",upi_qr_url:""};
let state = loadState();
let hotelName = state.hotelName;
const initialMenu=[...DEFAULT_MENU.filter(item=>!state.removedDishIds.includes(item.id)),...state.addedDishes];
let MENU=initialMenu.map((item,index)=>({...item,sortOrder:Number.isInteger(item.sortOrder)?item.sortOrder:initialMenu.slice(0,index).filter(previous=>previous.category===item.category).length}));
syncMenuCategories();
let cart = {};
let selectedCategory = "All";
let selectedPayment = "Cash";
let selectedRating = 5;
let counterFilter = "all";
let toastTimer;
let dishPreviewUrl = "";
const backend = window.hotelBackend;
let backendReady = false;
let staffRole = null;
let staffUser = null;
let pendingView = null;
let realtimeChannel = null;
let customerTrackedOrder = null;
let customerTrackingToken = null;
let customerTrackingTimer = null;
let customerTrackingRequestActive = false;
let customerCancellationPending = false;
let customerTrackingError = "";
let customerOrderTokens = [];
let customerOrderHistory = [];
let customerOrderHistoryLoading = false;
let customerOrderHistoryError = "";
let customerOrderStorageError = "";
let customerHistoryRequestActive = false;
let customerHistoryRefreshQueued = false;
let offerExpiryTimer = null;
let offerSetupMissing = false;
let editingDishId = "";
let loadingOlderOrders = false;
let analyticsRefreshTimer = null;
let salesReportRefreshTimer = null;
let salesReportRequest = 0;
let staffManagementRequest = false;

function loadState() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}");
    const addedDishes=Array.isArray(saved.addedDishes)?saved.addedDishes.filter(dish=>dish&&typeof dish.id==="string"&&typeof dish.name==="string"&&typeof dish.category==="string"&&Number.isFinite(dish.price)&&dish.price>0&&(!dish.photo||(typeof dish.photo==="string"&&dish.photo.length<=1400000&&/^data:image\/(?:jpeg|png|webp);base64,/.test(dish.photo)))):[];
    const removedDishIds=Array.isArray(saved.removedDishIds)?saved.removedDishIds.filter(id=>typeof id==="string"):[];
    const offers=Array.isArray(saved.offers)?saved.offers.filter(offer=>offer&&typeof offer.id==="string"&&typeof offer.title==="string"&&typeof offer.description==="string"&&["percentage","fixed"].includes(offer.discount_type)&&Number.isFinite(offer.discount_value)&&typeof offer.start_date==="string"&&typeof offer.end_date==="string"&&["active","inactive"].includes(offer.status)&&(!offer.banner_image||typeof offer.banner_image==="string")):[];
    const savedHotelName=typeof saved.hotelName==="string"?saved.hotelName.trim():"";
    const savedSettings=saved.hotelSettings&&typeof saved.hotelSettings==="object"?saved.hotelSettings:{};
    const hotelSettings={...DEFAULT_HOTEL_SETTINGS,...savedSettings,name:savedHotelName.length>0&&savedHotelName.length<=80?savedHotelName:DEFAULT_HOTEL_NAME};
    const menuCategories=Array.isArray(saved.menuCategories)?saved.menuCategories.filter(category=>category&&typeof category.name==="string"&&Number.isInteger(category.sortOrder)):[];
    return {orders:Array.isArray(saved.orders)?saved.orders:[],feedback:Array.isArray(saved.feedback)?saved.feedback:[],offers,addedDishes,removedDishIds,menuCategories,hotelName:hotelSettings.name,hotelSettings,analytics:null,salesReport:null,salesReportPeriod:"today",staffMembers:[],staffManagementError:"",orderHasMore:false};
  } catch (error) {
    console.error("Could not read saved restaurant data.", error);
    return {orders:[],feedback:[],offers:[],addedDishes:[],removedDishIds:[],menuCategories:[],hotelName:DEFAULT_HOTEL_NAME,hotelSettings:{...DEFAULT_HOTEL_SETTINGS},analytics:null,salesReport:null,salesReportPeriod:"today",staffMembers:[],staffManagementError:"",orderHasMore:false};
  }
}
function syncMenuCategories() {
  const categories=Array.isArray(state.menuCategories)?state.menuCategories.slice():[];
  const known=new Set(categories.map(category=>category.name));
  MENU.forEach(item=>{
    if(!known.has(item.category)){
      categories.push({name:item.category,sortOrder:categories.length?Math.max(...categories.map(category=>category.sortOrder))+1:0});
      known.add(item.category);
    }
  });
  state.menuCategories=categories.sort((a,b)=>a.sortOrder-b.sortOrder||a.name.localeCompare(b.name));
  sortMenuItems();
}
function sortMenuItems() {
  const categoryOrder=new Map((state.menuCategories||[]).map((category,index)=>[category.name,index]));
  MENU.sort((a,b)=>(categoryOrder.get(a.category)??Number.MAX_SAFE_INTEGER)-(categoryOrder.get(b.category)??Number.MAX_SAFE_INTEGER)||(a.sortOrder||0)-(b.sortOrder||0)||a.name.localeCompare(b.name));
}
function saveState() {
  if(backend&&backend.enabled)return true;
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); return true; }
  catch (error) { console.error("Could not save restaurant data.", error); showToast("Could not save. Please check browser storage."); return false; }
}
function formatMoney(value) { return "₹" + Number(value || 0).toLocaleString("en-IN"); }
function getTableNumber() {
  const raw = new URLSearchParams(location.search).get("table") || "04";
  return /^[a-z0-9-]{1,12}$/i.test(raw) ? raw : "04";
}
const tableNumber = getTableNumber();
function tableDisplay() { return String(tableNumber).padStart(2,"0"); }
function updateOwnerTableUrl() {
  const raw=document.getElementById("qr-table-number").value.trim();
  const urlField=document.getElementById("qr-table-url");
  if(!/^[a-z0-9-]{1,12}$/i.test(raw)){urlField.value="";return;}
  const url=new URL(location.href);
  url.searchParams.set("view","customer");
  url.searchParams.set("table",raw.padStart(2,"0"));
  urlField.value=url.href;
}
function escapeHtml(value) { return String(value).replace(/[&<>"']/g,char=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[char])); }
function safeHttpsUrl(value) {
  try{
    const url=new URL(value);
    return url.protocol==="https:"?url.href:"";
  }catch(error){
    return "";
  }
}
function showToast(message) {
  const toast = document.getElementById("toast");
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(()=>toast.classList.remove("show"),2600);
}
function renderHotelBrand() {
  document.title=`${hotelName} — Table Ordering`;
  document.querySelectorAll("[data-hotel-name]").forEach(element=>{element.textContent=hotelName;});
  const initials=hotelName.replace(/[^a-z0-9]/gi,"").slice(0,2).toUpperCase()||"HT";
  document.querySelectorAll("[data-hotel-initials]").forEach(element=>{element.textContent=initials;});
  document.querySelector(".brand").setAttribute("aria-label",`${hotelName} home`);
  const input=document.getElementById("hotel-name-input");
  if(input&&document.activeElement!==input)input.value=hotelName;
}
function timeFieldValue(value) { return String(value||"").slice(0,5)||"09:00"; }
function formatHoursTime(value) {
  const [hours,minutes]=timeFieldValue(value).split(":").map(Number);
  return new Date(Date.UTC(2020,0,1,hours,minutes)).toLocaleTimeString("en-IN",{hour:"numeric",minute:"2-digit",hour12:true,timeZone:"UTC"});
}
function isWithinRestaurantHours(settings=state.hotelSettings) {
  const current=new Date().toLocaleTimeString("en-GB",{hour:"2-digit",minute:"2-digit",hour12:false,timeZone:"Asia/Kolkata"});
  const opens=timeFieldValue(settings.opens_at);
  const closes=timeFieldValue(settings.closes_at);
  if(opens===closes)return true;
  return opens<closes?current>=opens&&current<closes:current>=opens||current<closes;
}
function isRestaurantOpen() {
  return Boolean(state.hotelSettings.accepting_orders)&&isWithinRestaurantHours();
}
function renderRestaurantStatus() {
  const isOpen=isRestaurantOpen();
  document.getElementById("restaurant-status-label").textContent=isOpen?"Restaurant is open":state.hotelSettings.accepting_orders?"Restaurant is closed":"Orders are paused";
  document.getElementById("restaurant-hours-label").textContent=`Today · ${formatHoursTime(state.hotelSettings.opens_at)} – ${formatHoursTime(state.hotelSettings.closes_at)}`;
  document.querySelector(".open-status").classList.toggle("closed",!isOpen);
  const status=document.getElementById("backend-status");
  if(backendReady)status.hidden=isOpen;
  if(backendReady&&!isOpen)status.textContent=state.hotelSettings.accepting_orders?"The restaurant is currently closed. Please order during opening hours.":"Online ordering is temporarily paused by the restaurant.";
}
function renderHotelSettingsForm() {
  const settings=state.hotelSettings;
  const setValue=(id,value)=>{const input=document.getElementById(id);if(input&&document.activeElement!==input)input.value=value;};
  setValue("hotel-name-input",settings.name||hotelName);
  setValue("hotel-opens-at",timeFieldValue(settings.opens_at));
  setValue("hotel-closes-at",timeFieldValue(settings.closes_at));
  setValue("hotel-upi-id",settings.upi_id||"");
  setValue("hotel-upi-qr-url",settings.upi_qr_url||"");
  const accepting=document.getElementById("hotel-accepting-orders");
  if(accepting&&document.activeElement!==accepting)accepting.checked=Boolean(settings.accepting_orders);
}
function customerOrderStatusMessage(status) {
  return ({
    new:"Your order has been received. The kitchen will start shortly.",
    preparing:"Your order is being prepared.",
    ready:"Your order is ready to be served.",
    served:"Your order has been served.",
    cancelled:"Your order has been cancelled."
  })[status]||"Your order status is unavailable.";
}
function renderCustomerOrderStatus() {
  const panel=document.getElementById("customer-order-status");
  if(!customerTrackedOrder){
    if(customerTrackingToken){
      panel.innerHTML=`<p>${customerTrackingError||"Checking your latest order status..."}</p>`;
      panel.hidden=false;
    }else{
      panel.hidden=true;
      panel.textContent="";
    }
    return;
  }
  const statusLabels={new:"Received",preparing:"Preparing",ready:"Ready",served:"Served",cancelled:"Cancelled"};
  const status=statusLabels[customerTrackedOrder.status]?customerTrackedOrder.status:"unknown";
  const label=statusLabels[customerTrackedOrder.status]||"Status unavailable";
  const table=customerTrackedOrder.table==null||customerTrackedOrder.table===""?"—":escapeHtml(customerTrackedOrder.table);
  const upiId=String(state.hotelSettings.upi_id||"").trim();
  const qrUrl=safeHttpsUrl(state.hotelSettings.upi_qr_url||"");
  const paymentInfo=customerTrackedOrder.status!=="cancelled"&&customerTrackedOrder.payment==="Online"&&(upiId||qrUrl)?`<div class="order-payment-details"><b>Pay online to ${escapeHtml(hotelName)}</b>${upiId?`<p>UPI ID: <strong>${escapeHtml(upiId)}</strong></p><a class="button button-outline" href="upi://pay?pa=${encodeURIComponent(upiId)}&pn=${encodeURIComponent(hotelName)}&am=${encodeURIComponent(customerTrackedOrder.total||0)}&cu=INR&tn=${encodeURIComponent(`Order ${customerTrackedOrder.number}`)}">Pay with UPI</a>`:""}${qrUrl?`<img src="${escapeHtml(qrUrl)}" alt="UPI payment QR code" class="upi-qr-image">`:""}</div>`:"";
  const cancelButton=customerTrackedOrder.status==="new"?`<button type="button" class="button button-outline button-small customer-cancel-button" data-cancel-customer-order ${customerCancellationPending?"disabled":""}>${customerCancellationPending?"Cancelling…":"Cancel order"}</button>`:"";
  const refundNote=customerTrackedOrder.status==="cancelled"?`<small class="customer-order-cancel-note">Online refunds, if applicable, are handled manually by hotel staff.</small>`:"";
  panel.innerHTML=`<div class="customer-order-status-head"><strong>Order ${escapeHtml(customerTrackedOrder.number)}</strong><span class="customer-order-status-badge ${status}">${label}</span></div><p>${customerOrderStatusMessage(customerTrackedOrder.status)}</p><small>Table ${table}</small>${paymentInfo}${cancelButton}${refundNote}${customerTrackingError?`<small class="customer-order-status-error">${customerTrackingError}</small>`:""}`;
  panel.hidden=false;
}
function renderCustomerOrderHistory() {
  const container=document.getElementById("customer-order-history-list");
  if(!container)return;
  if(staffRole){
    container.innerHTML=`<div class="customer-history-empty">Order history is available in the customer view.</div>`;
    return;
  }
  if(customerOrderHistoryLoading){
    container.innerHTML=`<div class="customer-history-empty">Loading your recent orders…</div>`;
    return;
  }
  if(customerOrderStorageError||customerOrderHistoryError){
    container.innerHTML=`<div class="customer-history-empty">${escapeHtml(customerOrderStorageError||customerOrderHistoryError)}</div>`;
    return;
  }
  const orders=(backend&&backend.enabled?customerOrderHistory:state.orders).slice().sort((a,b)=>new Date(b.createdAt)-new Date(a.createdAt)).slice(0,10);
  if(!orders.length){
    container.innerHTML=`<div class="customer-history-empty">Orders placed from this browser will appear here.</div>`;
    return;
  }
  container.innerHTML=orders.map(order=>{
    const items=Array.isArray(order.items)?order.items.map(item=>`${item.qty} × ${item.name}`).join(", "):"";
    const createdAt=new Date(order.createdAt);
    const date=Number.isNaN(createdAt.getTime())?"":createdAt.toLocaleString("en-IN",{day:"numeric",month:"short",hour:"2-digit",minute:"2-digit"});
    const status=order.status||"unknown";
    const cancelButton=status==="new"?`<button type="button" class="button button-small button-cancel" data-cancel-history-token="${escapeHtml(order.trackingToken||"")}" data-cancel-history-id="${escapeHtml(order.id||"")}" ${customerCancellationPending?"disabled":""}>Cancel order</button>`:"";
    const table=order.table==null||order.table===""?"—":escapeHtml(order.table);
    const refundNote=status==="cancelled"&&order.payment==="Online"&&order.paid?`<small class="customer-order-cancel-note">Any refund is handled manually by hotel staff.</small>`:"";
    return `<article class="customer-history-card"><div class="customer-history-card-head"><strong>Order ${escapeHtml(order.number||"—")}</strong><span class="status-badge ${escapeHtml(status)}">${escapeHtml(orderStatusLabel(status))}</span></div><small>${escapeHtml(date)} · Table ${table}</small><p>${escapeHtml(items)}</p>${refundNote}<div class="customer-history-card-foot"><strong>${formatMoney(order.total||0)}</strong>${cancelButton}</div></article>`;
  }).join("");
}
function loadCustomerOrderTokens() {
  try{
    const serialized=localStorage.getItem(CUSTOMER_ORDER_HISTORY_STORAGE_KEY);
    if(!serialized){
      const currentToken=localStorage.getItem(ORDER_TRACKING_STORAGE_KEY);
      customerOrderTokens=currentToken&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(currentToken)?[currentToken]:[];
      customerOrderStorageError="";
      return customerOrderTokens;
    }
    const parsed=JSON.parse(serialized);
    if(!parsed||parsed.format!=="im-hotel-order-history"||parsed.version!==1||!Array.isArray(parsed.tokens)||parsed.tokens.length>MAX_CUSTOMER_ORDER_HISTORY||parsed.tokens.some(token=>typeof token!=="string"||! /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(token))){
      throw new Error("Saved customer order history has an unsupported format.");
    }
    customerOrderTokens=[...new Set(parsed.tokens)];
    customerOrderStorageError="";
    return customerOrderTokens;
  }catch(error){
    console.error("Could not read saved customer order history.",error);
    customerOrderTokens=[];
    customerOrderStorageError="Saved order history could not be read on this browser.";
    return customerOrderTokens;
  }
}
function rememberCustomerOrderToken(token) {
  if(typeof token!=="string"||! /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(token)){
    console.error("Could not save an invalid order tracking token.");
    customerOrderStorageError="This order could not be added to browser history.";
    return false;
  }
  const existing=loadCustomerOrderTokens();
  if(customerOrderStorageError)return false;
  const tokens=[token,...existing.filter(item=>item!==token)].slice(0,MAX_CUSTOMER_ORDER_HISTORY);
  try{
    localStorage.setItem(CUSTOMER_ORDER_HISTORY_STORAGE_KEY,JSON.stringify({format:"im-hotel-order-history",version:1,tokens}));
    customerOrderTokens=tokens;
    customerOrderStorageError="";
    return true;
  }catch(error){
    console.error("Could not save customer order history.",error);
    customerOrderStorageError="Order history could not be saved on this browser.";
    return false;
  }
}
async function refreshCustomerOrderHistory() {
  if(customerHistoryRequestActive){
    customerHistoryRefreshQueued=true;
    return;
  }
  customerHistoryRequestActive=true;
  customerOrderHistoryLoading=true;
  renderCustomerOrderHistory();
  try{
    if(backend&&backend.enabled){
      if(!backendReady)throw new Error("The hotel server is not ready.");
      const tokens=loadCustomerOrderTokens();
      if(customerOrderStorageError)throw new Error(customerOrderStorageError);
      customerOrderHistory=tokens.length?await backend.getCustomerOrderHistory(tokens):[];
    }else{
      customerOrderHistory=state.orders.slice();
    }
    customerOrderHistoryError="";
    if(customerTrackingToken){
      const current=customerOrderHistory.find(order=>order.trackingToken===customerTrackingToken);
      if(current)customerTrackedOrder={...customerTrackedOrder,...current};
    }
  }catch(error){
    console.error("Could not refresh customer order history.",error);
    customerOrderHistoryError="Order history could not be refreshed. Try again.";
  }finally{
    customerOrderHistoryLoading=false;
    customerHistoryRequestActive=false;
    renderCustomerOrderHistory();
    renderCustomerOrderStatus();
    if(customerHistoryRefreshQueued){
      customerHistoryRefreshQueued=false;
      refreshCustomerOrderHistory();
    }
  }
}
function loadCustomerTrackingToken() {
  let token=null;
  try{token=localStorage.getItem(ORDER_TRACKING_STORAGE_KEY);}catch(error){console.error("Could not read the saved order tracking token.",error);}
  if(!token){
  try{
      token=sessionStorage.getItem(ORDER_TRACKING_STORAGE_KEY);
      if(token)localStorage.setItem(ORDER_TRACKING_STORAGE_KEY,token);
    }catch(error){console.error("Could not read the session order tracking token.",error);}
  }
  if(!token){
    const tokens=loadCustomerOrderTokens();
    token=tokens[0]||null;
    if(token){
      try{localStorage.setItem(ORDER_TRACKING_STORAGE_KEY,token);}catch(error){console.error("Could not restore the latest order tracking token.",error);}
    }
  }
    if(!token)return null;
    if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(token)){
      console.warn("Ignoring an invalid saved order tracking token.");
    try{localStorage.removeItem(ORDER_TRACKING_STORAGE_KEY);}catch(error){console.error("Could not remove the invalid local tracking token.",error);}
    try{sessionStorage.removeItem(ORDER_TRACKING_STORAGE_KEY);}catch(error){console.error("Could not remove the invalid session tracking token.",error);}
      return null;
    }
    return token;
}
function saveCustomerTrackingToken(token) {
  customerTrackingToken=token;
  let savedLocally=false;
  let savedInSession=false;
  try{localStorage.setItem(ORDER_TRACKING_STORAGE_KEY,token);savedLocally=true;}catch(error){console.error("Could not save the local order tracking token.",error);}
  try{sessionStorage.setItem(ORDER_TRACKING_STORAGE_KEY,token);savedInSession=true;}catch(error){console.error("Could not save the session order tracking token.",error);}
  if(savedLocally)rememberCustomerOrderToken(token);
  else customerOrderStorageError="Order history could not be saved on this browser.";
  if(savedLocally||savedInSession){
    customerTrackingError="";
  }else{
    customerTrackingError="Live status will be available only while this page stays open.";
  }
}
async function refreshCustomerOrderStatus() {
  if(!customerTrackingToken||!backendReady||staffRole||customerTrackingRequestActive)return;
  const trackingToken=customerTrackingToken;
  customerTrackingRequestActive=true;
  try{
    const order=await backend.getOrderStatus(trackingToken);
    if(trackingToken!==customerTrackingToken||customerCancellationPending)return;
    const previousStatus=customerTrackedOrder&&customerTrackedOrder.status;
    customerTrackedOrder={...customerTrackedOrder,...order};
    customerOrderHistory=customerOrderHistory.map(item=>item.trackingToken===trackingToken?{...item,...order}:item);
    customerTrackingError="";
    renderCustomerOrderStatus();
    renderCustomerOrderHistory();
    if(previousStatus&&previousStatus!==order.status)showToast(customerOrderStatusMessage(order.status));
    if(["served","cancelled"].includes(order.status)&&customerTrackingTimer){
      clearInterval(customerTrackingTimer);
      customerTrackingTimer=null;
    }
  }catch(error){
    console.error("Could not refresh customer order status.",error);
    customerTrackingError="Live status could not be refreshed. Check your connection.";
    renderCustomerOrderStatus();
  }finally{
    customerTrackingRequestActive=false;
  }
}
async function cancelCustomerOrder(trackingToken=customerTrackingToken,orderId=null) {
  const order=trackingToken
  ?customerOrderHistory.find(item=>item.trackingToken===trackingToken)||(customerTrackedOrder&&customerTrackedOrder.trackingToken===trackingToken?customerTrackedOrder:null)
  :state.orders.find(item=>item.id===orderId)||customerOrderHistory.find(item=>item.id===orderId)||(!orderId?customerTrackedOrder:null);
  if(!order||order.status!=="new"||customerCancellationPending)return;
  if(!window.confirm(`Cancel order ${order.number}? If you already paid online, hotel staff must handle the refund manually.`))return;
  customerCancellationPending=true;
  renderCustomerOrderStatus();
  renderCustomerOrderHistory();
  try{
    let cancelledOrder;
    if(backend&&backend.enabled){
      if(!backendReady||!trackingToken)throw new Error("Order tracking is not ready. Please try again.");
      cancelledOrder=await backend.cancelCustomerOrder(trackingToken);
    }else{
      const localOrder=state.orders.find(item=>item.id===order.id);
      if(!localOrder||localOrder.status!=="new")throw new Error("This order can no longer be cancelled.");
      localOrder.status="cancelled";
      if(!saveState()){
        localOrder.status="new";
        throw new Error("Could not save the cancellation. Please try again.");
      }
      cancelledOrder=localOrder;
    }
    customerOrderHistory=customerOrderHistory.map(item=>(item.id===order.id||(trackingToken&&item.trackingToken===trackingToken))?{...item,...cancelledOrder,status:"cancelled"}:item);
    state.orders=state.orders.map(item=>item.id===order.id?{...item,...cancelledOrder,status:"cancelled"}:item);
    if(customerTrackedOrder&&(customerTrackedOrder.id===order.id||(trackingToken&&customerTrackedOrder.trackingToken===trackingToken))){
      customerTrackedOrder={...customerTrackedOrder,...cancelledOrder,status:"cancelled"};
    }
    if(trackingToken===customerTrackingToken&&customerTrackingTimer){
      clearInterval(customerTrackingTimer);
      customerTrackingTimer=null;
    }
    renderAllViews();
    showToast(`Order ${order.number} cancelled.`);
    if(backend&&backend.enabled)await refreshCustomerOrderHistory();
  }catch(error){
    console.error("Could not cancel customer order.",error);
    showToast(error.message||"Could not cancel order. Please contact hotel staff.");
    if(backend&&backend.enabled){
      await refreshCustomerOrderHistory();
      if(trackingToken===customerTrackingToken)await refreshCustomerOrderStatus();
    }
  }finally{
    customerCancellationPending=false;
    renderCustomerOrderStatus();
    renderCustomerOrderHistory();
  }
}
function startCustomerOrderTracking() {
  if(!customerTrackingToken||!backendReady||staffRole)return;
  if(customerTrackingTimer)clearInterval(customerTrackingTimer);
  refreshCustomerOrderStatus();
  customerTrackingTimer=setInterval(()=>{if(!document.hidden)refreshCustomerOrderStatus();},5000);
}
function init() {
  renderHotelBrand();
  renderHotelSettingsForm();
  renderRestaurantStatus();
  initOfferForm();
  scheduleOfferExpiryRefresh();
  document.getElementById("table-label").textContent = "Table " + tableDisplay();
  document.getElementById("cart-table-label").textContent = tableDisplay();
  const now = new Date();
  document.getElementById("today-label").textContent = now.toLocaleDateString("en-IN",{weekday:"short",day:"numeric",month:"short"});
  document.getElementById("counter-date").textContent = now.toLocaleDateString("en-IN",{weekday:"short",day:"numeric",month:"short",year:"numeric"});
  updateOwnerTableUrl();
  renderCategories();
  renderMenu();
  renderCart();
  renderAllViews();
  buildRatingButtons();
  bindEvents();
  setStaffProfile();
  setInterval(()=>{renderRestaurantStatus();renderCart();},60000);
  if(backend&&backend.enabled){
    changeView("customer",false);
    connectBackend(viewFromUrl());
  }else{
    changeView(viewFromUrl(),false);
  }
}
function viewFromUrl() {
  const requested=new URLSearchParams(location.search).get("view");
  if(requested==="owner")return "admin";
  return ["customer","kitchen","counter","admin"].includes(requested)?requested:"customer";
}
function canAccessView(view) {
  if(staffRole==="owner")return true;
  if(staffRole==="kitchen")return view==="kitchen";
  if(staffRole==="cashier")return view==="counter";
  return false;
}
function setStaffProfile() {
  const staffRoleLabel=document.getElementById("staff-role-label");
  staffRoleLabel.textContent=staffRole?`${staffRole} staff`:"";
  staffRoleLabel.hidden=!staffRole;
  const staffAuthButton=document.getElementById("staff-auth-button");
  staffAuthButton.textContent="Sign out";
  staffAuthButton.hidden=!staffRole;
  document.querySelectorAll(".nav-item").forEach(button=>{
    const view=button.dataset.view;
    button.hidden=view!=="customer"&&!canAccessView(view);
  });
}
async function refreshBackendData() {
  const [menu,menuCategories]=await Promise.all([backend.loadMenu(),backend.loadMenuCategories()]);
  state.hotelSettings=await backend.loadHotelSettings();
  hotelName=state.hotelSettings.name;
  renderHotelBrand();
  renderHotelSettingsForm();
  renderRestaurantStatus();
  MENU=menu;
  state.menuCategories=menuCategories;
  syncMenuCategories();
  const currentIds=new Set(menu.map(item=>item.id));
  state.addedDishes=menu.filter(item=>!DEFAULT_MENU.some(defaultDish=>defaultDish.id===item.id));
  state.removedDishIds=DEFAULT_MENU.filter(item=>!currentIds.has(item.id)).map(item=>item.id);
  if(staffRole){
    const orderPage=await backend.loadOrders();
    state.orders=orderPage.orders;
    state.orderHasMore=orderPage.hasMore;
    state.feedback=staffRole==="owner"?await backend.loadFeedback():[];
    state.analytics=staffRole==="owner"?await backend.loadOrderAnalytics():null;
    state.salesReport=staffRole==="owner"?await backend.loadSalesReport(state.salesReportPeriod||"today"):null;
    state.staffMembers=[];
    state.staffManagementError="";
    if(staffRole==="owner"){
      try{
        const staffResult=await backend.manageStaff("list");
        state.staffMembers=Array.isArray(staffResult.staff)?staffResult.staff:[];
      }catch(error){
        console.error("Could not load staff members.",error);
        state.staffManagementError="Deploy the manage-staff Edge Function to enable staff management.";
      }
    }
  }else{
    state.orders=[];
    state.feedback=[];
    state.analytics=null;
    state.salesReport=null;
    state.staffMembers=[];
    state.staffManagementError="";
    state.orderHasMore=false;
  }
  try{
    state.offers=await backend.loadOffers(staffRole==="owner");
    offerSetupMissing=false;
  }catch(error){
    if(error.code!=="PGRST205"&&error.code!=="42P01")throw error;
    console.warn("The offers table is missing. Run the updated supabase-setup.sql to enable offers.",error);
    state.offers=[];
    offerSetupMissing=true;
  }
  Object.keys(cart).forEach(id=>{if(!currentIds.has(id))delete cart[id];});
  if(!MENU.some(item=>item.category===selectedCategory))selectedCategory="All";
  renderCategories();
  renderMenu();
  renderCart();
  renderAllViews();
}
async function handleRealtimeEvent(table,payload) {
  const deleted=payload.eventType==="DELETE";
  const row=deleted?payload.old:payload.new;
  if(table==="menu_items"){
    const id=row&&row.id;
    if(deleted&&id){
      MENU=MENU.filter(item=>item.id!==id);
      delete cart[id];
    }else if(row&&row.id){
      const item=backend.fromMenuRow(row);
      const index=MENU.findIndex(existing=>existing.id===item.id);
      if(index<0)MENU.push(item);else MENU[index]=item;
      if(!state.menuCategories.some(category=>category.name===item.category)){
        state.menuCategories.push({name:item.category,sortOrder:state.menuCategories.length});
      }
    }
    sortMenuItems();
    if(!MENU.some(item=>item.category===selectedCategory))selectedCategory="All";
    renderCategories();
    renderMenu();
    renderCart();
    renderAdmin();
    return;
  }
  if(table==="menu_categories"){
    const name=row&&row.name;
    if(name){
      state.menuCategories=state.menuCategories.filter(category=>category.name!==name);
      if(!deleted)state.menuCategories.push({name,sortOrder:row.sort_order});
      syncMenuCategories();
      renderCategories();
      renderMenu();
      renderAdmin();
    }
    return;
  }
  if(table==="hotel_settings"&&row){
    state.hotelSettings={...state.hotelSettings,...row};
    hotelName=state.hotelSettings.name;
    renderHotelBrand();
    renderHotelSettingsForm();
    renderRestaurantStatus();
    renderCart();
    return;
  }
  if(table==="offers"){
    const id=row&&row.id;
    if(id)state.offers=state.offers.filter(offer=>offer.id!==id);
    if(!deleted&&row)state.offers=[row,...state.offers];
    renderAllViews();
    return;
  }
  if(table==="orders"){
    const id=row&&row.id;
    if(id){
      const wasLoaded=state.orders.some(order=>order.id===id);
      state.orders=state.orders.filter(order=>order.id!==id);
      if(!deleted){
        const order=backend.fromOrderRow(row);
        const cutoff=Date.now()-7*24*60*60*1000;
        if(wasLoaded||new Date(order.createdAt).getTime()>=cutoff){
          state.orders.push(order);
          state.orders.sort((a,b)=>new Date(b.createdAt)-new Date(a.createdAt));
        }
      }
    }
    if(staffRole==="owner"){
      scheduleOrderAnalyticsRefresh();
      scheduleSalesReportRefresh();
    }
    renderAllViews();
    return;
  }
  if(table==="feedback"&&staffRole==="owner"){
    const id=row&&row.id;
    if(id)state.feedback=state.feedback.filter(item=>item.id!==id);
    if(!deleted&&row)state.feedback.push(backend.fromFeedbackRow(row));
    state.feedback.sort((a,b)=>new Date(a.createdAt)-new Date(b.createdAt));
    renderAdmin();
  }
}
function scheduleOrderAnalyticsRefresh() {
  if(analyticsRefreshTimer)clearTimeout(analyticsRefreshTimer);
  analyticsRefreshTimer=setTimeout(async()=>{
    try{
      state.analytics=await backend.loadOrderAnalytics();
      renderAdmin();
    }catch(error){
      console.error("Could not refresh order analytics.",error);
      showToast("Order reports could not be refreshed.");
    }
  },250);
}
async function connectBackend(requestedView) {
  try{
    if(backend.unavailable)throw new Error("Supabase SDK did not load from the CDN.");
    const membership=await backend.getSessionRole();
    staffRole=membership?membership.role:null;
    staffUser=membership?membership.user:null;
    if(!membership){
      const {data:{session}}=await backend.client.auth.getSession();
      if(session)await backend.signOut();
    }
    await refreshBackendData();
    backendReady=true;
    if(!staffRole){
      customerTrackingToken=loadCustomerTrackingToken();
      if(customerTrackingToken)startCustomerOrderTracking();
      await refreshCustomerOrderHistory();
    }
    renderRestaurantStatus();
    renderCart();
    setStaffProfile();
    const desiredView=requestedView||"customer";
    if(desiredView!=="customer"){
      if(canAccessView(desiredView)){
        changeView(desiredView,false);
      }else if(!staffRole){
        pendingView=desiredView;
        document.getElementById("staff-login-modal").hidden=false;
      }else{
        showToast("Your staff account does not have access to that screen.");
      }
    }
    realtimeChannel=backend.subscribe((table,payload)=>handleRealtimeEvent(table,payload).catch(error=>{console.error("Could not apply live hotel update.",error);showToast("Live update failed. Check your connection.");}),Boolean(staffRole));
  }catch(error){
    console.error("Could not connect to the hotel backend.",error);
    document.getElementById("backend-status").hidden=false;
    showToast("Cloud setup is incomplete or unavailable. Orders cannot be submitted yet.");
  }
}
async function loginStaff(event) {
  event.preventDefault();
  const errorBox=document.getElementById("staff-login-error");
  errorBox.textContent="";
  try{
    await backend.signIn(document.getElementById("staff-email").value.trim(),document.getElementById("staff-password").value);
    const membership=await backend.getSessionRole();
    if(!membership){
      await backend.signOut();
      throw new Error("No staff role is assigned to this account.");
    }
    staffRole=membership.role;
    staffUser=membership.user;
    await refreshBackendData();
    backendReady=true;
    setStaffProfile();
    if(realtimeChannel)await backend.client.removeChannel(realtimeChannel);
    realtimeChannel=backend.subscribe((table,payload)=>handleRealtimeEvent(table,payload).catch(error=>{console.error("Could not apply live hotel update.",error);showToast("Live update failed. Check your connection.");}),true);
    const target=pendingView||({owner:"admin",kitchen:"kitchen",cashier:"counter"})[staffRole];
    if(!canAccessView(target)){
      errorBox.textContent="Your account is not permitted to open that screen.";
      return;
    }
    pendingView=null;
    document.getElementById("staff-login-modal").hidden=true;
    event.target.reset();
    changeView(target,true);
  }catch(error){
    console.error("Staff sign-in failed.",error);
    errorBox.textContent=error.message||"Could not sign in. Check your account and try again.";
  }
}
async function signOutStaff() {
  try{
    await backend.signOut();
    staffRole=null;
    staffUser=null;
    state.orders=[];
    state.feedback=[];
    setStaffProfile();
    await refreshBackendData();
    customerTrackingToken=loadCustomerTrackingToken();
    if(customerTrackingToken)startCustomerOrderTracking();
    await refreshCustomerOrderHistory();
    changeView("customer");
    showToast("Staff account signed out.");
  }catch(error){
    console.error("Staff sign-out failed.",error);
    showToast("Could not sign out. Please try again.");
  }
}
function renderCategories() {
  const categories=["All",...(state.menuCategories||[]).map(category=>category.name).filter(category=>MENU.some(item=>item.category===category))];
  document.getElementById("category-list").innerHTML = categories.map(category=>`<button class="category-button ${category===selectedCategory?"active":""}" data-category="${escapeHtml(category)}">${escapeHtml(category)}</button>`).join("");
}
function renderMenu() {
  const query = document.getElementById("menu-search").value.trim().toLowerCase();
  const dishes = MENU.filter(item=>(selectedCategory==="All"||item.category===selectedCategory)&&`${item.name} ${item.description}`.toLowerCase().includes(query));
  document.getElementById("menu-grid").innerHTML = dishes.length ? dishes.map(item=>`
    <article class="dish-card ${item.available===false?"sold-out":""}"><div class="dish-art ${item.photo?"has-photo":""}" style="background:${item.color}">${item.photo?`<img src="${item.photo}" alt="${escapeHtml(item.name)}">`:escapeHtml(item.emoji)}</div><div class="dish-info"><span class="veg-dot ${item.veg?"":"nonveg"}" title="${item.veg?"Vegetarian":"Non-vegetarian"}"></span><h3>${escapeHtml(item.name)}</h3><p class="dish-description">${escapeHtml(item.description)}</p><div class="dish-footer"><span class="dish-price">${formatMoney(item.price)}</span>${item.available===false?`<span class="sold-out-label">Sold out</span>`:`<button class="add-button" data-add="${escapeHtml(item.id)}" aria-label="Add ${escapeHtml(item.name)}">+</button>`}</div></div></article>`).join("") : `<div class="empty-state">No dishes found. Try another search.</div>`;
}
async function moveMenuCategory(name,direction) {
  const categories=state.menuCategories.map(category=>({...category})).sort((a,b)=>a.sortOrder-b.sortOrder);
  const index=categories.findIndex(category=>category.name===name);
  const target=index+direction;
  if(index<0||target<0||target>=categories.length)return;
  [categories[index],categories[target]]=[categories[target],categories[index]];
  categories.forEach((category,position)=>category.sortOrder=position);
  if(backend&&backend.enabled){
    if(!backendReady||staffRole!=="owner"){showToast("Sign in as the owner to reorder menu categories.");return;}
    try{
      await backend.reorderMenuCategories(categories.map(category=>category.name));
    }catch(error){
      console.error("Could not reorder menu categories.",error);
      showToast(error.message||"Could not reorder categories.");
      return;
    }
  }
  state.menuCategories=categories;
  sortMenuItems();
  saveState();
  renderCategories();
  renderMenu();
  renderAdmin();
}
async function moveMenuDish(id,direction) {
  const dish=MENU.find(item=>item.id===id);
  if(!dish)return;
  const dishes=MENU.filter(item=>item.category===dish.category).slice().sort((a,b)=>(a.sortOrder||0)-(b.sortOrder||0)||a.name.localeCompare(b.name));
  const index=dishes.findIndex(item=>item.id===id);
  const target=index+direction;
  if(index<0||target<0||target>=dishes.length)return;
  [dishes[index],dishes[target]]=[dishes[target],dishes[index]];
  if(backend&&backend.enabled){
    if(!backendReady||staffRole!=="owner"){showToast("Sign in as the owner to reorder dishes.");return;}
    try{
      await backend.reorderMenuItems(dish.category,dishes.map(item=>item.id));
    }catch(error){
      console.error("Could not reorder menu dishes.",error);
      showToast(error.message||"Could not reorder dishes.");
      return;
    }
  }
  dishes.forEach((item,position)=>item.sortOrder=position);
  if(!backend||!backend.enabled){
    dishes.forEach(item=>{
      if(DEFAULT_MENU.some(defaultDish=>defaultDish.id===item.id)&&!state.removedDishIds.includes(item.id)){
        state.removedDishIds=[...state.removedDishIds,item.id];
      }
      state.addedDishes=[...state.addedDishes.filter(saved=>saved.id!==item.id),item];
    });
  }
  sortMenuItems();
  saveState();
  renderCategories();
  renderMenu();
  renderAdmin();
}
function todayDateValue() {
  const parts=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Kolkata",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date());
  const values=Object.fromEntries(parts.map(part=>[part.type,part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}
function isOfferCurrent(offer) {
  const today=todayDateValue();
  return offer.status==="active"&&offer.start_date<=today&&offer.end_date>=today;
}
function getBestOfferDiscount(subtotal) {
  return (state.offers||[]).filter(isOfferCurrent).reduce((best,offer)=>{
    const value=Number(offer.discount_value)||0;
    const discount=offer.discount_type==="percentage"?Math.round(subtotal*value/100):Math.round(value);
    return Math.max(best,Math.min(subtotal,discount));
  },0);
}
function offerDiscountLabel(offer) {
  return offer.discount_type==="percentage"?`${offer.discount_value}% OFF`:`${formatMoney(offer.discount_value)} OFF`;
}
function renderCustomerOffers() {
  const container=document.getElementById("customer-offers");
  const active=(state.offers||[]).filter(isOfferCurrent);
  container.innerHTML=active.map(offer=>`<article class="customer-offer ${offer.banner_image?"has-banner":""}">${offer.banner_image?`<img class="customer-offer-image" src="${escapeHtml(offer.banner_image)}" alt="">`:""}<div class="customer-offer-copy"><span class="customer-offer-discount">${escapeHtml(offerDiscountLabel(offer))}</span><h3>${escapeHtml(offer.title)}</h3><p>${escapeHtml(offer.description)}</p><small>Valid through ${new Date(`${offer.end_date}T00:00:00`).toLocaleDateString("en-IN",{day:"numeric",month:"short",year:"numeric"})}</small></div></article>`).join("");
  container.hidden=active.length===0;
}
function scheduleOfferExpiryRefresh() {
  if(offerExpiryTimer)clearTimeout(offerExpiryTimer);
  const nextDay=new Date();
  nextDay.setHours(24,0,1,0);
  offerExpiryTimer=setTimeout(()=>{
    renderCustomerOffers();
    scheduleOfferExpiryRefresh();
  },nextDay.getTime()-Date.now());
}
function renderAdminOffers() {
  const offers=state.offers||[];
  document.getElementById("offer-setup-notice").hidden=!offerSetupMissing;
  document.getElementById("offer-count").textContent=`${offers.length} offer${offers.length===1?"":"s"}`;
  document.getElementById("admin-offers-list").innerHTML=offers.length?offers.slice().sort((a,b)=>String(b.created_at||"").localeCompare(String(a.created_at||""))).map(offer=>{
    const current=isOfferCurrent(offer);
    const label=current?"Active":offer.status==="inactive"?"Inactive":"Expired";
    return `<article class="admin-offer-row">${offer.banner_image?`<img class="admin-offer-image" src="${escapeHtml(offer.banner_image)}" alt="">`:`<span class="admin-offer-placeholder" aria-hidden="true">✦</span>`}<div class="admin-offer-info"><b>${escapeHtml(offer.title)}</b><small>${escapeHtml(offerDiscountLabel(offer))} · ${escapeHtml(offer.start_date)} – ${escapeHtml(offer.end_date)}</small></div><span class="admin-offer-status ${label.toLowerCase()}">${label}</span><button class="offer-toggle-button" type="button" data-offer-status="${escapeHtml(offer.id)}" data-next-status="${offer.status==="active"?"inactive":"active"}" aria-label="${offer.status==="active"?"Deactivate":"Activate"} ${escapeHtml(offer.title)}">${offer.status==="active"?"Deactivate":"Activate"}</button></article>`;
  }).join(""):`<p class="offer-list-empty">No offers yet. Create your first offer above.</p>`;
}
function initOfferForm() {
  const form=document.getElementById("offer-form");
  const today=todayDateValue();
  const start=document.getElementById("offer-start-date");
  const end=document.getElementById("offer-end-date");
  start.min=today;
  start.value=today;
  end.min=today;
  end.value=today;
  document.getElementById("offer-value-prefix").textContent="%";
  document.getElementById("offer-discount-type").addEventListener("change",event=>{
    const percentage=event.target.value==="percentage";
    document.getElementById("offer-value-prefix").textContent=percentage?"%":"₹";
    document.getElementById("offer-discount-value").max=percentage?"100":"1000000";
  });
  start.addEventListener("change",()=>{end.min=start.value||today;if(end.value<end.min)end.value=end.min;});
  document.getElementById("offer-status").addEventListener("change",event=>{
    document.getElementById("offer-status-label").textContent=event.target.checked?"Active":"Inactive";
  });
  document.getElementById("offer-banner").addEventListener("change",event=>{
    const file=event.target.files[0];
    document.getElementById("offer-banner-name").textContent=file?file.name:"No image selected";
  });
  document.getElementById("reset-offer").addEventListener("click",()=>{
    document.getElementById("offer-form-message").textContent="";
    document.getElementById("offer-form-message").className="offer-form-message";
  });
  form.addEventListener("reset",()=>setTimeout(()=>{
    document.getElementById("offer-status-label").textContent=document.getElementById("offer-status").checked?"Active":"Inactive";
    document.getElementById("offer-value-prefix").textContent=document.getElementById("offer-discount-type").value==="percentage"?"%":"₹";
    document.getElementById("offer-banner-name").textContent="No image selected";
    start.min=todayDateValue();
    start.value=todayDateValue();
    end.min=start.value;
    end.value=start.value;
  },0));
}
async function saveOffer(event) {
  event.preventDefault();
  const message=document.getElementById("offer-form-message");
  const button=document.getElementById("save-offer");
  const title=document.getElementById("offer-title").value.trim();
  const description=document.getElementById("offer-description").value.trim();
  const discountType=document.getElementById("offer-discount-type").value;
  const discountValue=Number(document.getElementById("offer-discount-value").value);
  const startDate=document.getElementById("offer-start-date").value;
  const endDate=document.getElementById("offer-end-date").value;
  const status=document.getElementById("offer-status").checked?"active":"inactive";
  const bannerFile=document.getElementById("offer-banner").files[0];
  if(!title||!description||title.length>80||description.length>240){
    message.textContent="Enter an offer title and description (up to 80 and 240 characters).";
    message.classList.add("error");
    return;
  }
  if(!["percentage","fixed"].includes(discountType)||!Number.isFinite(discountValue)||discountValue<=0||(discountType==="percentage"&&discountValue>100)){
    message.textContent=discountType==="percentage"?"Enter a discount percentage from 1 to 100.":"Enter a valid discount amount greater than 0.";
    message.classList.add("error");
    return;
  }
  if(!startDate||!endDate||startDate<todayDateValue()||endDate<startDate){
    message.textContent="Choose valid offer dates; the end date must be on or after the start date.";
    message.classList.add("error");
    return;
  }
  if(bannerFile&&(!["image/jpeg","image/png","image/webp"].includes(bannerFile.type)||bannerFile.size>8*1024*1024)){
    message.textContent="Choose a JPG, PNG or WebP banner smaller than 8 MB.";
    message.classList.add("error");
    return;
  }
  if(backend&&backend.enabled&&(!backendReady||staffRole!=="owner")){
    message.textContent="Sign in as the owner to manage offers.";
    message.classList.add("error");
    return;
  }
  if(backend&&backend.enabled&&offerSetupMissing){
    message.textContent="Run the updated supabase-setup.sql in Supabase before saving offers.";
    message.classList.add("error");
    return;
  }
  button.disabled=true;
  message.textContent="";
  message.className="offer-form-message";
  const offer={id:crypto.randomUUID(),created_at:new Date().toISOString(),title,description,discount_type:discountType,discount_value:discountValue,banner_image:null,start_date:startDate,end_date:endDate,status};
  try{
    let savedOffer=offer;
    if(backend&&backend.enabled){
      savedOffer=await backend.addOffer(offer,bannerFile||null);
    }else if(bannerFile){
      savedOffer.banner_image=await compressDishPhoto(bannerFile);
    }
    const previousOffers=state.offers||[];
    state.offers=[savedOffer,...previousOffers];
    if(!saveState()){
      state.offers=previousOffers;
      throw new Error("Could not save this offer in browser storage.");
    }
    renderAllViews();
    document.getElementById("offer-form").reset();
    message.textContent="Offer saved successfully.";
    message.classList.add("success");
  }catch(error){
    console.error("Could not save offer.",error);
    message.textContent=error.message||"Could not save this offer. Please try again.";
    message.classList.add("error");
  }finally{
    button.disabled=false;
  }
}
async function changeOfferStatus(id,status) {
  const offer=(state.offers||[]).find(item=>item.id===id);
  if(!offer)return;
  const previousOffers=state.offers;
  try{
    let updated={...offer,status};
    if(backend&&backend.enabled){
      if(!backendReady||staffRole!=="owner")throw new Error("Sign in as the owner to manage offers.");
      updated=await backend.updateOfferStatus(id,status);
    }else{
      state.offers=state.offers.map(item=>item.id===id?updated:item);
      if(!saveState()){
        state.offers=previousOffers;
        throw new Error("Could not save the offer status.");
      }
    }
    state.offers=state.offers.map(item=>item.id===id?updated:item);
    renderAllViews();
    showToast(`Offer ${status==="active"?"activated":"deactivated"}.`);
  }catch(error){
    state.offers=previousOffers;
    console.error("Could not update offer status.",error);
    showToast(error.message||"Could not update the offer status.");
  }
}
function renderCart() {
  Object.keys(cart).forEach(id=>{const item=MENU.find(dish=>dish.id===id);if(!item||item.available===false)delete cart[id];});
  const entries = Object.entries(cart);
  const count = entries.reduce((sum,[,qty])=>sum+qty,0);
  const subtotal = entries.reduce((sum,[id,qty])=>sum+MENU.find(item=>item.id===id).price*qty,0);
  const discount=getBestOfferDiscount(subtotal);
  const tax = Math.round((subtotal-discount)*.05);
  document.getElementById("cart-count").textContent = count;
  document.getElementById("cart-subtotal").textContent = formatMoney(subtotal);
  document.getElementById("cart-discount").textContent = `−${formatMoney(discount)}`;
  document.getElementById("cart-discount-row").hidden=discount===0;
  document.getElementById("cart-tax").textContent = formatMoney(tax);
  document.getElementById("cart-total").textContent = formatMoney(subtotal-discount+tax);
  document.getElementById("place-order").disabled = count===0||!isRestaurantOpen()||(backend&&backend.enabled&&!backendReady);
  document.getElementById("cart-items").innerHTML = count ? entries.map(([id,qty])=>{
    const item=MENU.find(dish=>dish.id===id);
    return `<div class="cart-item"><div class="cart-item-info"><b>${escapeHtml(item.name)}</b><small>${formatMoney(item.price*qty)}</small></div><div class="qty-control"><button data-qty="${id}" data-delta="-1" aria-label="Remove one">−</button><span>${qty}</span><button data-qty="${id}" data-delta="1" aria-label="Add one">+</button></div></div>`;
  }).join("") : `<div class="empty-cart"><span>🛍️</span><b>Your cart is waiting</b><small>Add something delicious from the menu.</small></div>`;
}
function renderAllViews() {
  renderCustomerOrderStatus();
  renderCustomerOrderHistory();
  renderCustomerOffers();
  renderKitchen();
  renderCounter();
  renderAdmin();
}
function orderStatusLabel(status) { return ({new:"New",preparing:"Preparing",ready:"Ready",served:"Served",cancelled:"Cancelled"})[status] || status; }
async function cancelKitchenOrderFromView(orderId,button) {
  const order=state.orders.find(item=>item.id===orderId);
  if(!order||order.archivedAt||!["new","preparing","ready"].includes(order.status))return;
  const refundNotice=order.payment==="Online"&&order.paid?" If payment was received, the refund must be handled manually.":"";
  if(!window.confirm(`Cancel order ${order.number}?${refundNotice}`))return;
  button.disabled=true;
  try{
    let cancelledOrder;
    if(backend&&backend.enabled){
      if(!backendReady)throw new Error("The hotel server is not ready. Please try again.");
      cancelledOrder=await backend.cancelKitchenOrder(orderId);
    }else{
      const previousStatus=order.status;
      order.status="cancelled";
      if(!saveState()){
        order.status=previousStatus;
        throw new Error("Could not save the cancellation. Please try again.");
      }
      cancelledOrder=order;
    }
    state.orders=state.orders.map(item=>item.id===cancelledOrder.id?cancelledOrder:item);
    renderAllViews();
    showToast(`Order ${order.number} cancelled.`);
  }catch(error){
    console.error("Could not cancel kitchen order.",error);
    showToast(error.message||"Could not cancel order.");
    button.disabled=false;
  }
}
function renderKitchen() {
  const active = state.orders.filter(order=>!order.archivedAt&&order.status!=="served"&&order.status!=="cancelled");
  const counts = {new:0,preparing:0,ready:0};
  active.forEach(order=>counts[order.status]=(counts[order.status]||0)+1);
  document.getElementById("kitchen-count").textContent=counts.new;
  document.getElementById("kpi-new").textContent=counts.new;
  document.getElementById("kpi-preparing").textContent=counts.preparing;
  document.getElementById("kpi-ready").textContent=counts.ready;
  const container=document.getElementById("kitchen-orders");
  container.innerHTML=active.length ? active.slice().reverse().map(order=>{
    const next=order.status==="new"?"preparing":order.status==="preparing"?"ready":"served";
    const action=order.status==="new"?"Start preparing":order.status==="preparing"?"Mark ready":"Mark served";
    const tableNumber=order.table==null||order.table===""?"—":escapeHtml(order.table);
    return `<article class="order-card"><div class="order-card-head"><div class="order-card-title"><span class="order-table-badge"><small>TABLE</small><strong>${tableNumber}</strong></span><div><span class="order-number">${escapeHtml(order.number)}</span><span class="order-time">${new Date(order.createdAt).toLocaleTimeString("en-IN",{hour:"2-digit",minute:"2-digit"})}</span></div></div><span class="status-badge ${order.status}">${orderStatusLabel(order.status)}</span></div><div class="order-meta"><span>${escapeHtml(order.customerName||"Guest")} · ${order.items.reduce((sum,item)=>sum+item.qty,0)} items · ${escapeHtml(order.payment)}</span></div><div class="order-item-list">${order.items.map(item=>`<div class="order-item-line"><span>${item.qty} × ${escapeHtml(item.name)}</span><span>${formatMoney(item.price*item.qty)}</span></div>`).join("")}</div><div class="order-card-foot"><span>${order.discount?`<small class="order-discount-note">Discount ${formatMoney(order.discount)}</small>`:""}</span><strong>${formatMoney(order.total)}</strong><div class="order-card-actions"><button type="button" class="button button-small button-cancel" data-cancel-order="${escapeHtml(order.id)}">Cancel</button><button type="button" class="button button-small ${next==="served"?"button-outline":"button-success"}" data-status="${escapeHtml(order.id)}" data-next="${next}">${action} <span>→</span></button></div></div></article>`;
  }).join(""):`<div class="empty-state">No active orders. New orders will appear here.</div>`;
}
function orderRow(order,includeAction) {
  const time=new Date(order.createdAt).toLocaleTimeString("en-IN",{hour:"2-digit",minute:"2-digit"});
  const items=order.items.map(item=>`${item.qty}× ${item.name}`).join(", ");
  const paid=order.paid;
  const cancelled=order.status==="cancelled";
  const paymentStatus=cancelled?`Cancelled · ${paid?"Paid":"Payment due"}`:paid?"Paid":"Payment due";
  return `<tr><td>${escapeHtml(order.number)}</td><td>${time}</td><td>Table ${escapeHtml(order.table)}</td><td>${escapeHtml(order.customerName||"Guest")}</td><td title="${escapeHtml(items)}">${escapeHtml(items.length>36?items.slice(0,33)+"…":items)}</td><td><span class="pay-tag ${order.payment==="Online"?"online":""}">${escapeHtml(order.payment)}</span></td><td>${formatMoney(order.discount||0)}</td><td>${formatMoney(order.total)}</td><td><span class="status-text ${cancelled?"cancelled":paid?"":"unpaid"}">${paymentStatus}</span></td>${includeAction?`<td>${paid||cancelled?"":`<button class="table-action" data-paid="${escapeHtml(order.id)}">Mark paid</button>`}</td>`:""}</tr>`;
}
function renderCounter() {
  const today=new Date().toDateString();
  const visibleOrders=state.orders.filter(order=>!order.archivedAt);
  const todayOrders=visibleOrders.filter(order=>new Date(order.createdAt).toDateString()===today);
  document.getElementById("counter-orders").textContent=todayOrders.filter(order=>order.status!=="cancelled").length;
  document.getElementById("counter-cash").textContent=formatMoney(todayOrders.filter(order=>order.payment==="Cash"&&order.paid).reduce((sum,order)=>sum+order.total,0));
  document.getElementById("counter-online").textContent=formatMoney(todayOrders.filter(order=>order.payment==="Online").reduce((sum,order)=>sum+order.total,0));
  const filtered=visibleOrders.filter(order=>counterFilter==="all"||(counterFilter==="paid"?order.paid:!order.paid));
  document.getElementById("counter-rows").innerHTML=filtered.slice().sort((a,b)=>new Date(b.createdAt)-new Date(a.createdAt)).map(order=>orderRow(order,true)).join("");
  document.getElementById("counter-empty").classList.toggle("hidden",filtered.length>0);
  document.getElementById("load-older-counter").hidden=!state.orderHasMore;
}
function renderAdmin() {
  const orders=state.orders;
  const reportableOrders=orders.filter(order=>order.status!=="cancelled");
  const report=state.analytics;
  const revenue=report?Number(report.revenue||0):orders.filter(order=>order.paid).reduce((sum,order)=>sum+order.total,0);
  document.getElementById("admin-revenue").textContent=formatMoney(revenue);
  document.getElementById("admin-orders").textContent=report?Number(report.order_count||0):reportableOrders.length;
  document.getElementById("admin-average").textContent=formatMoney(report?Number(report.average||0):(reportableOrders.length?Math.round(reportableOrders.reduce((sum,order)=>sum+order.total,0)/reportableOrders.length):0));
  const averageRating=state.feedback.length?state.feedback.reduce((sum,item)=>sum+item.rating,0)/state.feedback.length:0;
  document.getElementById("admin-rating").textContent=state.feedback.length?averageRating.toFixed(1):"—";
  document.getElementById("admin-feedback-count").textContent=state.feedback.length?`${state.feedback.length} guest review${state.feedback.length===1?"":"s"}`:"No feedback yet";
  const popular={};
  reportableOrders.forEach(order=>order.items.forEach(item=>{if(!popular[item.id]){const dish=MENU.find(menuItem=>menuItem.id===item.id);popular[item.id]={qty:0,revenue:0,name:item.name,emoji:dish?.emoji||"🍽️",color:dish?.color||"#e8ecdf",photo:dish?.photo||""};}popular[item.id].qty+=item.qty;popular[item.id].revenue+=item.price*item.qty;}));
  const top=report&&Array.isArray(report.popular)?report.popular.map(item=>{const dish=MENU.find(menuItem=>menuItem.id===item.id);return [item.id,{...item,emoji:dish?.emoji||"🍽️",color:dish?.color||"#e8ecdf",photo:dish?.photo||""}];}):Object.entries(popular).sort((a,b)=>b[1].qty-a[1].qty).slice(0,4);
  document.getElementById("popular-dishes").innerHTML=top.length?top.map(([,data])=>`<div class="popular-row"><span class="popular-emoji ${data.photo?"has-photo":""}" style="background:${data.color}">${data.photo?`<img src="${data.photo}" alt="">`:escapeHtml(data.emoji)}</span><span class="popular-info"><b>${escapeHtml(data.name)}</b><small>${data.qty} ordered</small></span><span class="popular-total">${formatMoney(data.revenue)}</span></div>`).join(""):`<div class="table-empty">Popular dishes will show after your first order.</div>`;
  document.getElementById("menu-dish-count").textContent=`${MENU.length} dishes`;
  document.getElementById("menu-category-order-list").innerHTML=(state.menuCategories||[]).map((category,index)=>`<div class="menu-category-order-row"><b>${escapeHtml(category.name)}</b><div><button type="button" class="order-move-button" data-move-category="${escapeHtml(category.name)}" data-direction="-1" aria-label="Move ${escapeHtml(category.name)} up" ${index===0?"disabled":""}>↑</button><button type="button" class="order-move-button" data-move-category="${escapeHtml(category.name)}" data-direction="1" aria-label="Move ${escapeHtml(category.name)} down" ${index===state.menuCategories.length-1?"disabled":""}>↓</button></div></div>`).join("")||`<div class="table-empty">Menu categories will appear here.</div>`;
  document.getElementById("menu-manager-list").innerHTML=(state.menuCategories||[]).map(category=>{
    const dishes=MENU.filter(item=>item.category===category.name);
    return dishes.map((item,index)=>`<div class="menu-manager-row"><span class="popular-emoji ${item.photo?"has-photo":""}" style="background:${item.color}">${item.photo?`<img src="${item.photo}" alt="">`:escapeHtml(item.emoji)}</span><span class="popular-info"><b>${escapeHtml(item.name)}</b><small>${escapeHtml(item.category)}${item.veg?" · Vegetarian":" · Non-vegetarian"}${item.available===false?" · Sold out":""}</small></span><button type="button" class="order-move-button" data-move-dish="${escapeHtml(item.id)}" data-direction="-1" aria-label="Move ${escapeHtml(item.name)} up" ${index===0?"disabled":""}>↑</button><button type="button" class="order-move-button" data-move-dish="${escapeHtml(item.id)}" data-direction="1" aria-label="Move ${escapeHtml(item.name)} down" ${index===dishes.length-1?"disabled":""}>↓</button><span class="popular-total">${formatMoney(item.price)}</span><button class="edit-dish-button" data-edit-dish="${escapeHtml(item.id)}">Edit</button><button class="availability-button" data-toggle-availability="${escapeHtml(item.id)}" aria-label="${item.available===false?"Mark available":"Mark sold out"} ${escapeHtml(item.name)}">${item.available===false?"Available":"Sold out"}</button><button class="delete-dish-button" data-delete-dish="${escapeHtml(item.id)}" aria-label="Delete ${escapeHtml(item.name)}" title="Remove dish">Delete</button></div>`).join("");
  }).join("")||`<div class="table-empty">No dishes in the menu.</div>`;
  document.getElementById("feedback-list").innerHTML=state.feedback.length?state.feedback.slice().sort((a,b)=>new Date(b.createdAt)-new Date(a.createdAt)).slice(0,3).map(item=>`<article class="feedback-entry"><div class="feedback-entry-head"><span class="feedback-stars">${"★".repeat(item.rating)}${"☆".repeat(5-item.rating)}</span><time>${new Date(item.createdAt).toLocaleDateString("en-IN",{day:"numeric",month:"short"})}</time></div><p>${escapeHtml(item.message)}</p><div class="feedback-author">${item.phone?escapeHtml(item.phone):"Guest"}${item.optIn?" · Opted in to offers":""}</div></article>`).join(""):`<div class="table-empty">Guest feedback will appear here.</div>`;
  document.getElementById("offer-subscribers").textContent=new Set(state.feedback.filter(item=>item.optIn&&item.phone).map(item=>item.phone)).size;
  renderAdminOffers();
  renderSalesReport();
  renderStaffManagement();
  const recent=orders.filter(order=>!order.archivedAt&&order.status!=="cancelled").slice().sort((a,b)=>new Date(b.createdAt)-new Date(a.createdAt)).slice(0,5);
  document.getElementById("admin-recent-orders").innerHTML=recent.map(order=>orderRow(order,false)).join("");
  document.getElementById("admin-empty").classList.toggle("hidden",recent.length>0);
  document.getElementById("load-older-admin").hidden=!state.orderHasMore;
}
function renderSalesReport() {
  const report=state.salesReport;
  document.getElementById("sales-report-period").value=state.salesReportPeriod||"today";
  if(!report){
    document.getElementById("sales-report-dates").textContent="Paid revenue, order volume and busy hours.";
    document.getElementById("report-order-count").textContent="—";
    document.getElementById("report-revenue").textContent="—";
    document.getElementById("report-average").textContent="—";
    document.getElementById("report-paid-count").textContent="—";
    document.getElementById("report-payment-split").innerHTML=`<div class="table-empty">Sales report is not available.</div>`;
    document.getElementById("report-hourly").innerHTML="";
    document.getElementById("report-daily").innerHTML="";
    return;
  }
  const formatDate=value=>new Date(`${value}T00:00:00+05:30`).toLocaleDateString("en-IN",{day:"numeric",month:"short"});
  const dateLabel=report.start_date===report.end_date?formatDate(report.start_date):`${formatDate(report.start_date)} – ${formatDate(report.end_date)}`;
  document.getElementById("sales-report-dates").textContent=`${dateLabel} · Archived orders included`;
  document.getElementById("report-order-count").textContent=Number(report.order_count||0).toLocaleString("en-IN");
  document.getElementById("report-revenue").textContent=formatMoney(report.revenue);
  document.getElementById("report-average").textContent=formatMoney(report.average_order_value);
  document.getElementById("report-paid-count").textContent=Number(report.paid_order_count||0).toLocaleString("en-IN");
  document.getElementById("report-payment-split").innerHTML=`<div class="report-payment-row"><span>Cash collected</span><strong>${formatMoney(report.cash_revenue)}</strong></div><div class="report-payment-row"><span>Online collected</span><strong>${formatMoney(report.online_revenue)}</strong></div>`;
  const busyHours=(report.hourly||[]).filter(hour=>Number(hour.orders)>0).sort((a,b)=>Number(b.orders)-Number(a.orders)).slice(0,6);
  const maxHourOrders=Math.max(1,...busyHours.map(hour=>Number(hour.orders)));
  document.getElementById("report-hourly").innerHTML=busyHours.length?busyHours.map(hour=>`<div class="report-bar-row"><span>${String(hour.hour).padStart(2,"0")}:00</span><span class="report-bar"><i style="width:${Math.round(Number(hour.orders)/maxHourOrders*100)}%"></i></span><b>${Number(hour.orders)}</b></div>`).join(""):`<div class="table-empty">No orders in this period.</div>`;
  const daily=report.daily||[];
  const maxDailyRevenue=Math.max(1,...daily.map(day=>Number(day.revenue)));
  document.getElementById("report-daily").innerHTML=daily.map(day=>`<div class="report-daily-row"><span>${formatDate(day.date)}</span><span>${Number(day.orders)} orders</span><span class="report-bar"><i style="width:${Math.round(Number(day.revenue)/maxDailyRevenue*100)}%"></i></span><strong>${formatMoney(day.revenue)}</strong></div>`).join("")||`<div class="table-empty">No sales in this period.</div>`;
}
async function loadSalesReport(period) {
  state.salesReportPeriod=period;
  state.salesReport=null;
  const request=++salesReportRequest;
  const status=document.getElementById("sales-report-status");
  renderSalesReport();
  if(!backendReady||staffRole!=="owner"){
    status.textContent="Sign in as the owner to load reports.";
    renderSalesReport();
    return;
  }
  status.textContent="Loading report…";
  try{
    const report=await backend.loadSalesReport(period);
    if(request!==salesReportRequest)return;
    state.salesReport=report;
    status.textContent="";
    renderSalesReport();
  }catch(error){
    if(request!==salesReportRequest)return;
    console.error("Could not load sales report.",error);
    status.textContent=error.message||"Sales report could not be loaded.";
  }
}
function scheduleSalesReportRefresh() {
  if(salesReportRefreshTimer)clearTimeout(salesReportRefreshTimer);
  salesReportRefreshTimer=setTimeout(()=>loadSalesReport(state.salesReportPeriod||"today"),300);
}
function renderStaffManagement() {
  const status=document.getElementById("staff-management-status");
  if(state.staffManagementError)status.textContent=state.staffManagementError;
  const staff=state.staffMembers||[];
  document.getElementById("staff-member-list").innerHTML=staff.length?staff.map(member=>`<div class="staff-member-row" data-staff-member="${escapeHtml(member.user_id)}"><span class="staff-member-email"><b>${escapeHtml(member.email||"Staff account")}</b><small>${escapeHtml(member.created_at?new Date(member.created_at).toLocaleDateString("en-IN"):"")}${member.user_id===staffUser?.id?" · You":""}</small></span><select class="form-input" data-staff-role aria-label="Role for ${escapeHtml(member.email||"staff member")}" ${member.user_id===staffUser?.id?"disabled":""}><option value="owner" ${member.role==="owner"?"selected":""}>Owner</option><option value="kitchen" ${member.role==="kitchen"?"selected":""}>Kitchen</option><option value="cashier" ${member.role==="cashier"?"selected":""}>Cashier</option></select><button type="button" class="button button-outline" data-save-staff="${escapeHtml(member.user_id)}" ${member.user_id===staffUser?.id?"disabled":""}>Save role</button><button type="button" class="danger-text-button" data-remove-staff="${escapeHtml(member.user_id)}" ${member.user_id===staffUser?.id?"disabled":""}>Remove</button></div>`).join(""):`<div class="table-empty">${state.staffManagementError?"Staff list unavailable until the Edge Function is deployed.":"No staff accounts are assigned yet."}</div>`;
}
async function reloadStaffMembers() {
  const result=await backend.manageStaff("list");
  state.staffMembers=Array.isArray(result.staff)?result.staff:[];
  state.staffManagementError="";
  renderStaffManagement();
}
async function submitStaffInvitation(event) {
  event.preventDefault();
  if(staffManagementRequest)return;
  if(!backendReady||staffRole!=="owner"){showToast("Sign in as the owner to manage staff.");return;}
  const email=document.getElementById("staff-invite-email").value.trim();
  const role=document.getElementById("staff-invite-role").value;
  const status=document.getElementById("staff-management-status");
  const button=document.getElementById("staff-invite-submit");
  staffManagementRequest=true;
  button.disabled=true;
  status.textContent="Sending invitation…";
  try{
    const result=await backend.manageStaff("invite",{email,role});
    event.target.reset();
    status.textContent=result.invited?`Invitation sent to ${email}.`:`Existing account ${email} assigned to ${role}.`;
    try{
      await reloadStaffMembers();
    }catch(error){
      console.error("Staff access was saved, but the staff list did not refresh.",error);
      status.textContent+=" Reload the dashboard to refresh the list.";
    }
  }catch(error){
    console.error("Could not invite staff member.",error);
    status.textContent=error.message||"Could not send staff invitation.";
  }finally{
    staffManagementRequest=false;
    button.disabled=false;
  }
}
async function saveStaffRole(userId,select) {
  if(staffManagementRequest||!backendReady||staffRole!=="owner")return;
  const member=state.staffMembers.find(item=>item.user_id===userId);
  if(!member||member.role===select.value)return;
  staffManagementRequest=true;
  document.getElementById("staff-management-status").textContent="Updating staff role…";
  try{
    await backend.manageStaff("set-role",{userId,role:select.value});
    document.getElementById("staff-management-status").textContent="Staff role updated.";
    try{
      await reloadStaffMembers();
    }catch(error){
      console.error("Staff role was updated, but the staff list did not refresh.",error);
      document.getElementById("staff-management-status").textContent="Role updated. Reload the dashboard to refresh the staff list.";
    }
  }catch(error){
    console.error("Could not update staff role.",error);
    select.value=member.role;
    document.getElementById("staff-management-status").textContent=error.message||"Could not update staff role.";
  }finally{
    staffManagementRequest=false;
  }
}
async function removeStaffMember(userId) {
  const member=state.staffMembers.find(item=>item.user_id===userId);
  if(!member||staffManagementRequest||!backendReady||staffRole!=="owner"||!window.confirm(`Remove staff access for ${member.email||"this account"}? The Supabase Auth account itself will not be deleted.`))return;
  staffManagementRequest=true;
  document.getElementById("staff-management-status").textContent="Removing staff access…";
  try{
    await backend.manageStaff("remove",{userId});
    document.getElementById("staff-management-status").textContent="Staff access removed.";
    try{
      await reloadStaffMembers();
    }catch(error){
      console.error("Staff access was removed, but the staff list did not refresh.",error);
      document.getElementById("staff-management-status").textContent="Staff access removed. Reload the dashboard to refresh the list.";
    }
  }catch(error){
    console.error("Could not remove staff access.",error);
    document.getElementById("staff-management-status").textContent=error.message||"Could not remove staff access.";
  }finally{
    staffManagementRequest=false;
  }
}
async function saveHotelSettings(event) {
  event.preventDefault();
  const input=document.getElementById("hotel-name-input");
  const status=document.getElementById("hotel-name-status");
  const button=document.getElementById("save-hotel-settings");
  const name=input.value.trim();
  const opensAt=document.getElementById("hotel-opens-at").value;
  const closesAt=document.getElementById("hotel-closes-at").value;
  const upiId=document.getElementById("hotel-upi-id").value.trim();
  const upiQrUrl=document.getElementById("hotel-upi-qr-url").value.trim();
  if(!name||name.length>80||!opensAt||!closesAt||upiId.length>100||upiQrUrl.length>500){
    status.textContent="Enter a valid hotel name, opening hours, and payment details.";
    return;
  }
  button.disabled=true;
  status.textContent="";
  const settings={name,opens_at:opensAt,closes_at:closesAt,accepting_orders:document.getElementById("hotel-accepting-orders").checked,upi_id:upiId,upi_qr_url:upiQrUrl};
  try{
    if(backend&&backend.enabled){
      if(!backendReady||staffRole!=="owner")throw new Error("Sign in as the owner to change hotel settings.");
      state.hotelSettings=await backend.updateHotelSettings(settings);
    }else{
      const previousSettings=state.hotelSettings;
      state.hotelSettings=settings;
      state.hotelName=name;
      if(!saveState()){
        state.hotelSettings=previousSettings;
        state.hotelName=previousSettings.name;
        throw new Error("Could not save hotel settings. Please check browser storage.");
      }
    }
    hotelName=state.hotelSettings.name;
    renderHotelBrand();
    renderHotelSettingsForm();
    renderRestaurantStatus();
    renderCart();
    status.textContent="Hotel settings saved.";
    showToast("Hotel settings updated.");
  }catch(error){
    console.error("Could not update hotel settings.",error);
    status.textContent=error.message||"Could not update hotel settings.";
  }finally{
    button.disabled=false;
  }
}
function changeView(view,updateHistory=true) {
  if(view==="owner")view="admin";
  if(view!=="customer"&&(!backend||!backend.enabled||!canAccessView(view))){
    if(backend&&backend.enabled&&!staffRole){
      pendingView=view;
      document.getElementById("staff-login-modal").hidden=false;
    }else{
      showToast(backend&&backend.enabled?"Your staff account does not have access to that screen.":"Staff access requires a configured hotel account.");
    }
    view="customer";
    updateHistory=false;
  }
  document.querySelectorAll(".view").forEach(element=>element.classList.remove("active-view"));
  const target=document.getElementById(`${view}-view`);
  if(!target)return;
  target.classList.add("active-view");
  document.querySelectorAll(".nav-item").forEach(button=>button.classList.toggle("active",button.dataset.view===view));
  document.getElementById("page-crumb").textContent=({customer:"Customer menu",kitchen:"Kitchen display",counter:"Cash counter",admin:"Owner dashboard"})[view];
  if(updateHistory){
    const url=new URL(location.href);
    const route=view==="admin"?"owner":view;
    if(url.searchParams.get("view")!==route){
      url.searchParams.set("view",route);
      history.pushState({view}, "", url);
    }
  }
  window.scrollTo({top:0,behavior:"smooth"});
}
async function placeOrder() {
  if(!isRestaurantOpen()){renderRestaurantStatus();renderCart();showToast("The restaurant is currently closed or not accepting orders.");return;}
  const items=Object.entries(cart).map(([id,qty])=>{const item=MENU.find(dish=>dish.id===id);return item?{id,name:item.name,price:item.price,qty}:null;}).filter(Boolean);
  if(!items.length)return;
  const customerNameInput=document.getElementById("order-customer-name");
  const customerName=customerNameInput.value.trim();
  if(!customerName){
    customerNameInput.setCustomValidity("Please enter your name.");
    customerNameInput.reportValidity();
    customerNameInput.setCustomValidity("");
    return;
  }
  if(!customerNameInput.reportValidity())return;
  if(backend&&backend.enabled){
    if(!backendReady){showToast("The hotel server is not ready. Please try again shortly.");return;}
    try{
      const order=await backend.placeOrder(tableDisplay(),items,selectedPayment,customerName);
      state.orders.unshift(order);
      customerTrackedOrder=order;
      if(order.trackingToken){
        saveCustomerTrackingToken(order.trackingToken);
        startCustomerOrderTracking();
      }else{
        console.error("The order was placed without a tracking token.");
        customerTrackingError="Live order tracking is unavailable. Please ask hotel staff for an update.";
      }
      customerOrderHistory=[order,...customerOrderHistory.filter(item=>item.trackingToken!==order.trackingToken)];
      cart={};
      customerNameInput.value="";
      renderCart();
      renderAllViews();
      refreshCustomerOrderHistory();
      showToast(`Order ${order.number} sent to the kitchen!`);
    }catch(error){
      console.error("Could not place order.",error);
      showToast(error.message||"Could not send this order. Please ask hotel staff.");
    }
    return;
  }
  const subtotal=items.reduce((sum,item)=>sum+item.price*item.qty,0);
  const discount=getBestOfferDiscount(subtotal);
  const tax=Math.round((subtotal-discount)*.05);
  const order={id:`${Date.now()}-${Math.random().toString(36).slice(2,7)}`,number:`MH-${String(state.orders.length+1).padStart(3,"0")}`,table:tableDisplay(),customerName,items,subtotal,discount,tax,total:subtotal-discount+tax,payment:selectedPayment,paid:false,status:"new",archivedAt:null,createdAt:new Date().toISOString()};
  state.orders.push(order);
  customerTrackedOrder=order;
  customerOrderHistory=[order,...customerOrderHistory];
  saveState();
  cart={};
  customerNameInput.value="";
  renderCart();
  renderAllViews();
  showToast(`Order ${order.number} sent to the kitchen!`);
}
function buildRatingButtons() {
  document.getElementById("rating-stars").innerHTML=[1,2,3,4,5].map(value=>`<button type="button" data-rating="${value}" aria-label="${value} star${value>1?"s":""}">★</button>`).join("");
  updateRating();
}
function updateRating() {
  document.querySelectorAll("[data-rating]").forEach(button=>button.classList.toggle("active",Number(button.dataset.rating)<=selectedRating));
}
function openFeedback() { document.getElementById("feedback-modal").hidden=false; }
function closeFeedback() { document.getElementById("feedback-modal").hidden=true; }
function openDishModal(id="") {
  const categories=[...new Set(MENU.map(item=>item.category))];
  document.getElementById("dish-categories").innerHTML=categories.map(category=>`<option value="${escapeHtml(category)}"></option>`).join("");
  clearDishPreview();
  document.getElementById("dish-photo-preview").hidden=true;
  document.getElementById("dish-photo-preview-image").removeAttribute("src");
  document.getElementById("dish-photo-name").textContent="";
  const form=document.getElementById("dish-form");
  form.reset();
  editingDishId=id;
  document.getElementById("dish-editing-id").value=id;
  const editing=MENU.find(item=>item.id===id);
  document.getElementById("dish-emoji").parentElement.hidden=Boolean(editing);
  form.querySelector(".veg-choice").hidden=Boolean(editing);
  document.getElementById("dish-remove-photo-row").hidden=!editing||!editing.photo;
  document.getElementById("dish-modal-title").textContent=editing?"Edit dish":"Add a new dish";
  document.querySelector("#dish-modal .modal-copy").textContent=editing?"Update the dish details shown on the customer menu.":"Your dish will be available to customers as soon as you save it.";
  document.getElementById("dish-submit").innerHTML=editing?"Save changes <span>→</span>":"Add to menu <span>→</span>";
  if(editing){
    document.getElementById("dish-name").value=editing.name;
    document.getElementById("dish-description").value=editing.description;
    document.getElementById("dish-price").value=editing.price;
    document.getElementById("dish-category").value=editing.category;
    document.getElementById("dish-emoji").value=editing.emoji||"🍽️";
    document.getElementById("dish-veg").checked=editing.veg;
    if(editing.photo){
      document.getElementById("dish-photo-preview-image").src=editing.photo;
      document.getElementById("dish-photo-name").textContent="Current photo · choose a file to replace";
      document.getElementById("dish-photo-preview").hidden=false;
    }
  }else{
    document.getElementById("dish-veg").checked=true;
  }
  document.getElementById("dish-modal").hidden=false;
}
function clearDishPreview() {
  if(dishPreviewUrl)URL.revokeObjectURL(dishPreviewUrl);
  dishPreviewUrl="";
}
function compressDishPhoto(file) {
  return new Promise((resolve,reject)=>{
    const image=new Image();
    const url=URL.createObjectURL(file);
    image.onload=()=>{
      const scale=Math.min(1,720/Math.max(image.naturalWidth,image.naturalHeight));
      const canvas=document.createElement("canvas");
      canvas.width=Math.max(1,Math.round(image.naturalWidth*scale));
      canvas.height=Math.max(1,Math.round(image.naturalHeight*scale));
      const context=canvas.getContext("2d");
      if(!context){URL.revokeObjectURL(url);reject(new Error("Image canvas is unavailable."));return;}
      try {
        context.drawImage(image,0,0,canvas.width,canvas.height);
        resolve(canvas.toDataURL("image/jpeg",0.76));
      } catch(error) {
        reject(error);
      } finally {
        URL.revokeObjectURL(url);
      }
    };
    image.onerror=()=>{URL.revokeObjectURL(url);reject(new Error("Image could not be decoded."));};
    image.src=url;
  });
}
async function addDish(event) {
  event.preventDefault();
  const name=document.getElementById("dish-name").value.trim();
  const description=document.getElementById("dish-description").value.trim();
  const price=Number(document.getElementById("dish-price").value);
  const category=document.getElementById("dish-category").value.trim();
  if(!name||name.length>70||!category||category.length>40||!Number.isFinite(price)||price<=0){showToast("Enter a dish name, category and valid price.");return;}
  if(backend&&backend.enabled&&(!backendReady||staffRole!=="owner"||!staffUser)){showToast("Sign in as the owner to update the menu.");return;}
  const photoFile=document.getElementById("dish-photo").files[0];
  if(photoFile&&(!["image/jpeg","image/png","image/webp"].includes(photoFile.type)||photoFile.size>8*1024*1024)){showToast("Choose a JPG, PNG or WebP image smaller than 8 MB.");return;}
  let photoDataUrl="";
  if(photoFile){
    try { photoDataUrl=await compressDishPhoto(photoFile); }
    catch(error) { console.error("Could not process dish photo.",error); showToast("Could not read this photo. Try another image."); return; }
    if(photoDataUrl.length>1400000){showToast("This photo is too large after compression. Choose a smaller image.");return;}
  }
  const removePhoto=document.getElementById("dish-remove-photo").checked;
  if(editingDishId){
    const previous=MENU.find(item=>item.id===editingDishId);
    if(!previous)return;
    let updated={...previous,name,description,price,category};
    if(photoDataUrl)updated={...updated,photo:photoDataUrl};
    else if(removePhoto)updated={...updated,photo:"",photoPath:""};
    if(previous.category!==category){
      updated.sortOrder=MENU.filter(item=>item.category===category).reduce((max,item)=>Math.max(max,item.sortOrder||0),-1)+1;
    }
    try{
      if(backend&&backend.enabled)updated=await backend.updateDish(updated,previous.category,photoDataUrl,removePhoto,staffUser.id);
    }catch(error){
      console.error("Could not update menu item.",error);
      showToast(error.message||"Could not update this dish.");
      return;
    }
    MENU=MENU.map(item=>item.id===updated.id?updated:item);
    if(!DEFAULT_MENU.some(item=>item.id===updated.id))state.addedDishes=state.addedDishes.map(item=>item.id===updated.id?updated:item);
    else{
      if(!state.removedDishIds.includes(updated.id))state.removedDishIds=[...state.removedDishIds,updated.id];
      state.addedDishes=[...state.addedDishes.filter(item=>item.id!==updated.id),updated];
    }
    syncMenuCategories();
    if(!saveState())return;
    if(!MENU.some(item=>item.category===selectedCategory))selectedCategory="All";
    renderCategories();
    renderMenu();
    renderCart();
    renderAdmin();
    document.getElementById("dish-modal").hidden=true;
    clearDishPreview();
    showToast(`${name} updated.`);
    return;
  }
  let dish={id:`dish-${Date.now()}`,name,description:description||`Freshly prepared at ${hotelName}.`,price,category,emoji:document.getElementById("dish-emoji").value.trim()||"🍽️",photo:photoDataUrl,color:"#e8ecdf",veg:document.getElementById("dish-veg").checked,available:true,sortOrder:MENU.filter(item=>item.category===category).reduce((max,item)=>Math.max(max,item.sortOrder||0),-1)+1};
  if(backend&&backend.enabled){
    try{
      dish=await backend.addDish({...dish,ownerId:staffUser.id},photoDataUrl);
    }catch(error){
      console.error("Could not add menu item to Supabase.",error);
      showToast(error.message||"Could not save this dish to the hotel menu.");
      return;
    }
  }
  state.addedDishes.push(dish);
  MENU.push(dish);
  syncMenuCategories();
  if(!saveState()){state.addedDishes.pop();MENU.pop();return;}
  renderCategories();
  renderMenu();
  renderAdmin();
  document.getElementById("dish-modal").hidden=true;
  clearDishPreview();
  document.getElementById("dish-photo-preview").hidden=true;
  document.getElementById("dish-photo-name").textContent="";
  editingDishId="";
  document.getElementById("dish-editing-id").value="";
  showToast(`${name} added to the customer menu.`);
}
async function setDishAvailability(id,available) {
  const dish=MENU.find(item=>item.id===id);
  if(!dish)return;
  if(backend&&backend.enabled&&(!backendReady||staffRole!=="owner")){showToast("Sign in as the owner to update the menu.");return;}
  let updated={...dish,available};
  try{
    if(backend&&backend.enabled)updated=await backend.updateDish(updated,dish.category);
  }catch(error){
    console.error("Could not update dish availability.",error);
    showToast(error.message||"Could not update dish availability.");
    return;
  }
  MENU=MENU.map(item=>item.id===id?updated:item);
  if(backend&&backend.enabled){
    if(!DEFAULT_MENU.some(item=>item.id===id))state.addedDishes=state.addedDishes.map(item=>item.id===id?updated:item);
  }else if(DEFAULT_MENU.some(item=>item.id===id)){
    if(!state.removedDishIds.includes(id))state.removedDishIds=[...state.removedDishIds,id];
    state.addedDishes=[...state.addedDishes.filter(item=>item.id!==id),updated];
  }else{
    state.addedDishes=state.addedDishes.map(item=>item.id===id?updated:item);
  }
  if(!saveState())return;
  if(!available)delete cart[id];
  renderMenu();
  renderCart();
  renderAdmin();
  showToast(`${dish.name} marked ${available?"available":"sold out"}.`);
}
async function removeDish(id) {
  const dish=MENU.find(item=>item.id===id);
  if(!dish||!window.confirm(`Remove "${dish.name}" from the customer menu?`))return;
  if(backend&&backend.enabled){
    if(!backendReady||staffRole!=="owner"){showToast("Sign in as the owner to update the menu.");return;}
    try{
      await backend.removeDish(dish);
    }catch(error){
      console.error("Could not remove menu item from Supabase.",error);
      showToast(error.message||"Could not remove this dish from the hotel menu.");
      return;
    }
  }
  const previousAddedDishes=state.addedDishes;
  const previousRemovedDishIds=state.removedDishIds;
  const previousMenu=MENU;
  const previousCart=cart;
  const wasDefault=DEFAULT_MENU.some(item=>item.id===id);
  state.addedDishes=state.addedDishes.filter(item=>item.id!==id);
  if(wasDefault&&!state.removedDishIds.includes(id))state.removedDishIds=[...state.removedDishIds,id];
  MENU=MENU.filter(item=>item.id!==id);
  cart={...cart};
  delete cart[id];
  if(!MENU.some(item=>item.category===selectedCategory))selectedCategory="All";
  if(!saveState()){
    state.addedDishes=previousAddedDishes;
    state.removedDishIds=previousRemovedDishIds;
    MENU=previousMenu;
    cart=previousCart;
    renderCategories();
    renderMenu();
    renderCart();
    return;
  }
  renderCategories();
  renderMenu();
  renderCart();
  renderAllViews();
  showToast(`${dish.name} removed from the menu.`);
}
function downloadOrders() {
  if(!state.orders.length){showToast("There are no orders to export yet.");return;}
  const rows=[["Order no","Date","Table","Customer","Items","Payment","Discount","Total","Paid","Status","Archived"],...state.orders.map(order=>[order.number,new Date(order.createdAt).toLocaleString("en-IN"),order.table,order.customerName||"Guest",order.items.map(item=>`${item.qty}x ${item.name}`).join("; "),order.payment,order.discount||0,order.total,order.paid?"Yes":"No",orderStatusLabel(order.status),order.archivedAt?"Yes":"No"])];
  const csv=rows.map((row,index)=>row.map(value=>{let text=String(value);if(index>0&&/^[\s]*[=+\-@]/.test(text))text="'"+text;return `"${text.replace(/"/g,'""')}"`;}).join(",")).join("\r\n");
  const link=document.createElement("a");link.href=URL.createObjectURL(new Blob([csv],{type:"text/csv;charset=utf-8"}));link.download="mehfil-orders.csv";link.click();URL.revokeObjectURL(link.href);
}
function showOfferContacts() {
  const contacts=[...new Set(state.feedback.filter(item=>item.optIn&&item.phone).map(item=>item.phone))];
  if(!contacts.length){showToast("No guests have opted in to offers yet.");return;}
  alert(`Offer contacts (${contacts.length})\n\n${contacts.join("\n")}\n\nContact them only about the offers they agreed to receive.`);
}
async function archiveCompletedOrders() {
  if(!window.confirm("Archive all served orders? They will leave the kitchen and register, but remain in revenue and popular-dish reports."))return;
  if(backend&&backend.enabled){
    if(!backendReady||staffRole!=="owner"){showToast("Sign in as the owner to archive orders.");return;}
    try{
      await backend.archiveCompletedOrders();
    }catch(error){
      console.error("Could not archive completed orders.",error);
      showToast(error.message||"Could not archive completed orders.");
      return;
    }
  }else{
    state.orders=state.orders.map(order=>order.status==="served"?{...order,archivedAt:new Date().toISOString()}:order);
    if(!saveState())return;
  }
  state.orders=state.orders.map(order=>order.status==="served"?{...order,archivedAt:order.archivedAt||new Date().toISOString()}:order);
  renderAllViews();
  showToast("Served orders archived. Reports are preserved.");
}
async function loadOlderOrders() {
  if(loadingOlderOrders||!state.orderHasMore)return;
  if(!backend||!backend.enabled){state.orderHasMore=false;renderCounter();renderAdmin();return;}
  loadingOlderOrders=true;
  document.getElementById("load-older-admin").disabled=true;
  document.getElementById("load-older-counter").disabled=true;
  try{
    const oldest=state.orders.reduce((value,order)=>!value||new Date(order.createdAt)<new Date(value)?order.createdAt:value,null);
    const before=oldest||new Date(Date.now()-7*24*60*60*1000).toISOString();
    const page=await backend.loadOrders(before);
    const known=new Set(state.orders.map(order=>order.id));
    state.orders=[...state.orders,...page.orders.filter(order=>!known.has(order.id))].sort((a,b)=>new Date(b.createdAt)-new Date(a.createdAt));
    state.orderHasMore=page.hasMore;
    renderAllViews();
  }catch(error){
    console.error("Could not load older orders.",error);
    showToast(error.message||"Could not load older orders.");
  }finally{
    loadingOlderOrders=false;
    document.getElementById("load-older-admin").disabled=false;
    document.getElementById("load-older-counter").disabled=false;
  }
}
async function submitFeedback(event) {
  event.preventDefault();
  const phone=document.getElementById("feedback-phone").value.trim();
  const optIn=document.getElementById("offer-consent").checked;
  const phoneDigits=phone.replace(/\D/g,"");
  if(optIn&&!phone){document.getElementById("feedback-phone").focus();showToast("Add your mobile number to receive offers.");return;}
  if(phone&&(phoneDigits.length<7||phoneDigits.length>15)){document.getElementById("feedback-phone").focus();showToast("Enter a valid mobile number.");return;}
  const feedback={rating:selectedRating,message:document.getElementById("feedback-message").value.trim(),phone,optIn,createdAt:new Date().toISOString()};
  if(backend&&backend.enabled){
    if(!backendReady){showToast("The hotel server is not ready. Please try again later.");return;}
    try{
      await backend.submitFeedback(feedback);
      if(staffRole==="owner")state.feedback=await backend.loadFeedback();
    }catch(error){
      console.error("Could not submit guest feedback.",error);
      showToast(error.message||"Could not send feedback. Please try again.");
      return;
    }
  }else{
    state.feedback.push(feedback);
    saveState();
  }
  renderAdmin();
  event.target.reset();
  selectedRating=5;
  updateRating();
  closeFeedback();
  showToast("Thank you! Your feedback has been received.");
}
function bindEvents() {
  document.querySelectorAll(".nav-item").forEach(button=>button.addEventListener("click",()=>changeView(button.dataset.view)));
  document.getElementById("menu-search").addEventListener("input",renderMenu);
  document.getElementById("category-list").addEventListener("click",event=>{const button=event.target.closest("[data-category]");if(!button)return;selectedCategory=button.dataset.category;renderCategories();renderMenu();});
  document.getElementById("menu-grid").addEventListener("click",event=>{const button=event.target.closest("[data-add]");if(!button)return;const item=MENU.find(dish=>dish.id===button.dataset.add);if(!item||item.available===false){showToast("This dish is sold out.");return;}cart[item.id]=(cart[item.id]||0)+1;renderCart();});
  document.getElementById("cart-items").addEventListener("click",event=>{const button=event.target.closest("[data-qty]");if(!button)return;const id=button.dataset.qty;cart[id]=(cart[id]||0)+Number(button.dataset.delta);if(cart[id]<=0)delete cart[id];renderCart();});
  document.querySelectorAll(".payment-option").forEach(button=>button.addEventListener("click",()=>{selectedPayment=button.dataset.payment;document.querySelectorAll(".payment-option").forEach(option=>option.classList.toggle("selected",option===button));}));
  document.getElementById("place-order").addEventListener("click",placeOrder);
  document.getElementById("special-button").addEventListener("click",()=>{const special=MENU.find(item=>item.id==="butter-chicken");if(!special||special.available===false){showToast("Today's special is currently unavailable.");return;}cart["butter-chicken"]=(cart["butter-chicken"]||0)+1;renderCart();document.getElementById("menu-grid").scrollIntoView({behavior:"smooth",block:"center"});showToast("Chef's special added to your order.");});
  document.getElementById("table-link-button").addEventListener("click",async()=>{const url=new URL(location.href);url.searchParams.set("table",tableNumber);url.searchParams.set("view","customer");try{await navigator.clipboard.writeText(url.href);showToast("Table menu link copied. Use it to create this table's QR.");}catch(error){showToast(url.href);}});
  document.getElementById("qr-table-number").addEventListener("input",updateOwnerTableUrl);
  document.getElementById("copy-qr-table-url").addEventListener("click",async()=>{updateOwnerTableUrl();const url=document.getElementById("qr-table-url").value;if(!url){showToast("Enter a valid table number.");return;}try{await navigator.clipboard.writeText(url);showToast("Table link copied. Create a QR code from this link.");}catch(error){showToast(url);}});
  document.getElementById("feedback-open").addEventListener("click",openFeedback);
  document.querySelectorAll("[data-close-modal]").forEach(button=>button.addEventListener("click",()=>{const modal=button.closest(".modal-backdrop");modal.hidden=true;if(modal.id==="dish-modal")clearDishPreview();}));
  document.getElementById("feedback-modal").addEventListener("click",event=>{if(event.target.id==="feedback-modal")closeFeedback();});
  document.getElementById("dish-modal").addEventListener("click",event=>{if(event.target.id==="dish-modal"){event.currentTarget.hidden=true;clearDishPreview();}});
  document.getElementById("add-dish-button").addEventListener("click",openDishModal);
  document.getElementById("menu-manager-list").addEventListener("click",event=>{
    const move=event.target.closest("[data-move-dish]");
    if(move){moveMenuDish(move.dataset.moveDish,Number(move.dataset.direction));return;}
    const edit=event.target.closest("[data-edit-dish]");
    const availability=event.target.closest("[data-toggle-availability]");
    const remove=event.target.closest("[data-delete-dish]");
    if(edit)openDishModal(edit.dataset.editDish);
    else if(availability){const dish=MENU.find(item=>item.id===availability.dataset.toggleAvailability);if(dish)setDishAvailability(dish.id,dish.available===false);}
    else if(remove)removeDish(remove.dataset.deleteDish);
  });
  document.getElementById("menu-category-order-list").addEventListener("click",event=>{
    const move=event.target.closest("[data-move-category]");
    if(move)moveMenuCategory(move.dataset.moveCategory,Number(move.dataset.direction));
  });
  document.getElementById("dish-photo").addEventListener("change",event=>{
    const file=event.target.files[0];
    if(file)document.getElementById("dish-remove-photo").checked=false;
    if(!file)return;
    if(!["image/jpeg","image/png","image/webp"].includes(file.type)||file.size>8*1024*1024){event.target.value="";showToast("Choose a JPG, PNG or WebP image smaller than 8 MB.");return;}
    clearDishPreview();
    dishPreviewUrl=URL.createObjectURL(file);
    document.getElementById("dish-photo-preview-image").src=dishPreviewUrl;
    document.getElementById("dish-photo-name").textContent=file.name;
    document.getElementById("dish-photo-preview").hidden=false;
  });
  document.getElementById("staff-invite-form").addEventListener("submit",submitStaffInvitation);
  document.getElementById("staff-member-list").addEventListener("click",event=>{
    const save=event.target.closest("[data-save-staff]");
    const remove=event.target.closest("[data-remove-staff]");
    if(save){saveStaffRole(save.dataset.saveStaff,save.closest(".staff-member-row").querySelector("[data-staff-role]"));return;}
    if(remove)removeStaffMember(remove.dataset.removeStaff);
  });
  document.getElementById("sales-report-period").addEventListener("change",event=>loadSalesReport(event.target.value));
  document.getElementById("dish-form").addEventListener("submit",addDish);
  document.getElementById("hotel-settings-form").addEventListener("submit",saveHotelSettings);
  document.getElementById("offer-form").addEventListener("submit",saveOffer);
  document.getElementById("admin-offers-list").addEventListener("click",event=>{
    const button=event.target.closest("[data-offer-status]");
    if(button)changeOfferStatus(button.dataset.offerStatus,button.dataset.nextStatus);
  });
  document.getElementById("staff-auth-button").addEventListener("click",()=>staffRole?signOutStaff():document.getElementById("staff-login-modal").hidden=false);
  document.getElementById("staff-login-form").addEventListener("submit",loginStaff);
  document.getElementById("rating-stars").addEventListener("click",event=>{const button=event.target.closest("[data-rating]");if(!button)return;selectedRating=Number(button.dataset.rating);updateRating();});
  document.getElementById("feedback-form").addEventListener("submit",submitFeedback);
  document.getElementById("refresh-customer-order-history").addEventListener("click",refreshCustomerOrderHistory);
  document.getElementById("customer-order-history-list").addEventListener("click",event=>{
    const button=event.target.closest("[data-cancel-history-token]");
    if(button)cancelCustomerOrder(button.dataset.cancelHistoryToken||null,button.dataset.cancelHistoryId||null);
  });
  document.getElementById("customer-order-status").addEventListener("click",event=>{const button=event.target.closest("[data-cancel-customer-order]");if(button)cancelCustomerOrder();});
  document.getElementById("kitchen-orders").addEventListener("click",async event=>{
    const cancel=event.target.closest("[data-cancel-order]");
    if(cancel){await cancelKitchenOrderFromView(cancel.dataset.cancelOrder,cancel);return;}
    const button=event.target.closest("[data-status]");
    if(!button)return;
    const order=state.orders.find(item=>item.id===button.dataset.status);
    if(!order)return;
    if(backend&&backend.enabled){
      try{
        const updated=await backend.updateOrderStatus(order.id,button.dataset.next);
        state.orders=state.orders.map(item=>item.id===updated.id?updated:item);
        renderAllViews();
      }catch(error){
        console.error("Could not update kitchen order.",error);
        showToast(error.message||"Could not update order status.");
      }
      return;
    }
    order.status=button.dataset.next;
    saveState();
    renderAllViews();
  });
  document.getElementById("counter-rows").addEventListener("click",async event=>{const button=event.target.closest("[data-paid]");if(!button)return;const order=state.orders.find(item=>item.id===button.dataset.paid);if(!order)return;if(backend&&backend.enabled){try{const updated=await backend.markOrderPaid(order.id);state.orders=state.orders.map(item=>item.id===updated.id?updated:item);renderAllViews();showToast(`${order.number} marked as paid.`);}catch(error){console.error("Could not mark order paid.",error);showToast(error.message||"Could not update payment status.");}return;}order.paid=true;saveState();renderAllViews();showToast(`${order.number} marked as paid.`);});
  document.querySelectorAll(".filter-pill").forEach(button=>button.addEventListener("click",()=>{counterFilter=button.dataset.filter;document.querySelectorAll(".filter-pill").forEach(item=>item.classList.toggle("active",item===button));renderCounter();}));
  document.getElementById("export-orders").addEventListener("click",downloadOrders);
  document.getElementById("archive-completed-orders").addEventListener("click",archiveCompletedOrders);
  document.getElementById("load-older-admin").addEventListener("click",loadOlderOrders);
  document.getElementById("load-older-counter").addEventListener("click",loadOlderOrders);
  document.getElementById("offer-contacts").addEventListener("click",showOfferContacts);
  document.getElementById("all-feedback").addEventListener("click",()=>showToast(state.feedback.length?`${state.feedback.length} feedback entries are saved in the owner dashboard.`:"No feedback received yet."));
  document.querySelectorAll("[data-open-view]").forEach(button=>button.addEventListener("click",()=>changeView(button.dataset.openView)));
  window.addEventListener("popstate",()=>changeView(viewFromUrl(),false));
  window.addEventListener("storage",event=>{
    if((!backend||!backend.enabled)&&event.key===STORAGE_KEY){
      state=loadState();
      hotelName=state.hotelName;
      const savedMenu=[...DEFAULT_MENU.filter(item=>!state.removedDishIds.includes(item.id)),...state.addedDishes];
      MENU=savedMenu.map((item,index)=>({...item,sortOrder:Number.isInteger(item.sortOrder)?item.sortOrder:savedMenu.slice(0,index).filter(previous=>previous.category===item.category).length}));
      syncMenuCategories();
      Object.keys(cart).forEach(id=>{if(!MENU.some(item=>item.id===id))delete cart[id];});
      if(!MENU.some(item=>item.category===selectedCategory))selectedCategory="All";
      renderHotelBrand();
      renderCategories();
      renderMenu();
      renderCart();
      renderAllViews();
    }
  });
}
init();
