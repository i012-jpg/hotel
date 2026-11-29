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
const DEFAULT_HOTEL_NAME = "I.M HOTEL";
let state = loadState();
let hotelName = state.hotelName;
let MENU = [...DEFAULT_MENU.filter(item=>!state.removedDishIds.includes(item.id)), ...state.addedDishes];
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
let customerTrackingError = "";

function loadState() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}");
    const addedDishes=Array.isArray(saved.addedDishes)?saved.addedDishes.filter(dish=>dish&&typeof dish.id==="string"&&typeof dish.name==="string"&&typeof dish.category==="string"&&Number.isFinite(dish.price)&&dish.price>0&&(!dish.photo||(typeof dish.photo==="string"&&dish.photo.length<=1400000&&/^data:image\/(?:jpeg|png|webp);base64,/.test(dish.photo)))):[];
    const removedDishIds=Array.isArray(saved.removedDishIds)?saved.removedDishIds.filter(id=>typeof id==="string"):[];
    const savedHotelName=typeof saved.hotelName==="string"?saved.hotelName.trim():"";
    return {orders:Array.isArray(saved.orders)?saved.orders:[],feedback:Array.isArray(saved.feedback)?saved.feedback:[],addedDishes,removedDishIds,hotelName:savedHotelName.length>0&&savedHotelName.length<=80?savedHotelName:DEFAULT_HOTEL_NAME};
  } catch (error) {
    console.error("Could not read saved restaurant data.", error);
    return {orders:[],feedback:[],addedDishes:[],removedDishIds:[],hotelName:DEFAULT_HOTEL_NAME};
  }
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
function customerOrderStatusMessage(status) {
  return ({
    new:"Your order has been received. The kitchen will start shortly.",
    preparing:"Your order is being prepared.",
    ready:"Your order is ready to be served.",
    served:"Your order has been served."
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
  const statusLabels={new:"Received",preparing:"Preparing",ready:"Ready",served:"Served"};
  const status=statusLabels[customerTrackedOrder.status]?customerTrackedOrder.status:"unknown";
  const label=statusLabels[customerTrackedOrder.status]||"Status unavailable";
  const table=customerTrackedOrder.table==null||customerTrackedOrder.table===""?"—":escapeHtml(customerTrackedOrder.table);
  panel.innerHTML=`<div class="customer-order-status-head"><strong>Order ${escapeHtml(customerTrackedOrder.number)}</strong><span class="customer-order-status-badge ${status}">${label}</span></div><p>${customerOrderStatusMessage(customerTrackedOrder.status)}</p><small>Table ${table}</small>${customerTrackingError?`<small class="customer-order-status-error">${customerTrackingError}</small>`:""}`;
  panel.hidden=false;
}
function loadCustomerTrackingToken() {
  try{
    const token=sessionStorage.getItem(ORDER_TRACKING_STORAGE_KEY);
    if(!token)return null;
    if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(token)){
      console.warn("Ignoring an invalid saved order tracking token.");
      sessionStorage.removeItem(ORDER_TRACKING_STORAGE_KEY);
      return null;
    }
    return token;
  }catch(error){
    console.error("Could not read the saved order tracking token.",error);
    return null;
  }
}
function saveCustomerTrackingToken(token) {
  customerTrackingToken=token;
  try{
    sessionStorage.setItem(ORDER_TRACKING_STORAGE_KEY,token);
    customerTrackingError="";
  }catch(error){
    console.error("Could not save the order tracking token.",error);
    customerTrackingError="Live status will be available only while this page stays open.";
  }
}
async function refreshCustomerOrderStatus() {
  if(!customerTrackingToken||!backendReady||staffRole||customerTrackingRequestActive)return;
  const trackingToken=customerTrackingToken;
  customerTrackingRequestActive=true;
  try{
    const order=await backend.getOrderStatus(trackingToken);
    if(trackingToken!==customerTrackingToken)return;
    const previousStatus=customerTrackedOrder&&customerTrackedOrder.status;
    customerTrackedOrder={...customerTrackedOrder,...order};
    customerTrackingError="";
    renderCustomerOrderStatus();
    if(previousStatus&&previousStatus!==order.status)showToast(customerOrderStatusMessage(order.status));
    if(order.status==="served"&&customerTrackingTimer){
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
function startCustomerOrderTracking() {
  if(!customerTrackingToken||!backendReady||staffRole)return;
  if(customerTrackingTimer)clearInterval(customerTrackingTimer);
  refreshCustomerOrderStatus();
  customerTrackingTimer=setInterval(()=>{if(!document.hidden)refreshCustomerOrderStatus();},5000);
}
function init() {
  renderHotelBrand();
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
  document.getElementById("staff-role-label").textContent=staffRole?`${staffRole} staff`:"Staff access";
  document.getElementById("staff-auth-button").textContent=staffRole?"Sign out":"Login";
  document.querySelectorAll(".nav-item").forEach(button=>{
    const view=button.dataset.view;
    button.hidden=view!=="customer"&&Boolean(backend&&backend.enabled)&&!canAccessView(view);
  });
}
async function refreshBackendData() {
  const menu=await backend.loadMenu();
  hotelName=await backend.loadHotelName();
  renderHotelBrand();
  MENU=menu;
  const currentIds=new Set(menu.map(item=>item.id));
  state.addedDishes=menu.filter(item=>!DEFAULT_MENU.some(defaultDish=>defaultDish.id===item.id));
  state.removedDishIds=DEFAULT_MENU.filter(item=>!currentIds.has(item.id)).map(item=>item.id);
  if(staffRole){
    state.orders=await backend.loadOrders();
    state.feedback=staffRole==="owner"?await backend.loadFeedback():[];
  }else{
    state.orders=[];
    state.feedback=[];
  }
  Object.keys(cart).forEach(id=>{if(!currentIds.has(id))delete cart[id];});
  if(!MENU.some(item=>item.category===selectedCategory))selectedCategory="All";
  renderCategories();
  renderMenu();
  renderCart();
  renderAllViews();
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
    }
    document.getElementById("backend-status").hidden=true;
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
    realtimeChannel=backend.subscribe(()=>refreshBackendData().catch(error=>{console.error("Could not refresh live hotel data.",error);showToast("Live update failed. Check your connection.");}),Boolean(staffRole));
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
    realtimeChannel=backend.subscribe(()=>refreshBackendData().catch(error=>{console.error("Could not refresh live hotel data.",error);showToast("Live update failed. Check your connection.");}),true);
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
    changeView("customer");
    showToast("Staff account signed out.");
  }catch(error){
    console.error("Staff sign-out failed.",error);
    showToast("Could not sign out. Please try again.");
  }
}
function renderCategories() {
  const categories=["All",...new Set(MENU.map(item=>item.category))];
  document.getElementById("category-list").innerHTML = categories.map(category=>`<button class="category-button ${category===selectedCategory?"active":""}" data-category="${escapeHtml(category)}">${escapeHtml(category)}</button>`).join("");
}
function renderMenu() {
  const query = document.getElementById("menu-search").value.trim().toLowerCase();
  const dishes = MENU.filter(item=>(selectedCategory==="All"||item.category===selectedCategory)&&`${item.name} ${item.description}`.toLowerCase().includes(query));
  document.getElementById("menu-grid").innerHTML = dishes.length ? dishes.map(item=>`
    <article class="dish-card"><div class="dish-art ${item.photo?"has-photo":""}" style="background:${item.color}">${item.photo?`<img src="${item.photo}" alt="${escapeHtml(item.name)}">`:escapeHtml(item.emoji)}</div><div class="dish-info"><span class="veg-dot ${item.veg?"":"nonveg"}" title="${item.veg?"Vegetarian":"Non-vegetarian"}"></span><h3>${escapeHtml(item.name)}</h3><p class="dish-description">${escapeHtml(item.description)}</p><div class="dish-footer"><span class="dish-price">${formatMoney(item.price)}</span><button class="add-button" data-add="${item.id}" aria-label="Add ${escapeHtml(item.name)}">+</button></div></div></article>`).join("") : `<div class="empty-state">No dishes found. Try another search.</div>`;
}
function renderCart() {
  const entries = Object.entries(cart);
  const count = entries.reduce((sum,[,qty])=>sum+qty,0);
  const subtotal = entries.reduce((sum,[id,qty])=>sum+MENU.find(item=>item.id===id).price*qty,0);
  const tax = Math.round(subtotal*.05);
  document.getElementById("cart-count").textContent = count;
  document.getElementById("cart-subtotal").textContent = formatMoney(subtotal);
  document.getElementById("cart-tax").textContent = formatMoney(tax);
  document.getElementById("cart-total").textContent = formatMoney(subtotal+tax);
  document.getElementById("place-order").disabled = count===0||(backend&&backend.enabled&&!backendReady);
  document.getElementById("cart-items").innerHTML = count ? entries.map(([id,qty])=>{
    const item=MENU.find(dish=>dish.id===id);
    return `<div class="cart-item"><div class="cart-item-info"><b>${escapeHtml(item.name)}</b><small>${formatMoney(item.price*qty)}</small></div><div class="qty-control"><button data-qty="${id}" data-delta="-1" aria-label="Remove one">−</button><span>${qty}</span><button data-qty="${id}" data-delta="1" aria-label="Add one">+</button></div></div>`;
  }).join("") : `<div class="empty-cart"><span>🛍️</span><b>Your cart is waiting</b><small>Add something delicious from the menu.</small></div>`;
}
function renderAllViews() {
  renderCustomerOrderStatus();
  renderKitchen();
  renderCounter();
  renderAdmin();
}
function orderStatusLabel(status) { return ({new:"New",preparing:"Preparing",ready:"Ready",served:"Served"})[status] || status; }
function renderKitchen() {
  const active = state.orders.filter(order=>order.status!=="served");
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
    return `<article class="order-card"><div class="order-card-head"><div class="order-card-title"><span class="order-table-badge"><small>TABLE</small><strong>${tableNumber}</strong></span><div><span class="order-number">${escapeHtml(order.number)}</span><span class="order-time">${new Date(order.createdAt).toLocaleTimeString("en-IN",{hour:"2-digit",minute:"2-digit"})}</span></div></div><span class="status-badge ${order.status}">${orderStatusLabel(order.status)}</span></div><div class="order-meta"><span>${order.items.reduce((sum,item)=>sum+item.qty,0)} items · ${escapeHtml(order.payment)}</span></div><div class="order-item-list">${order.items.map(item=>`<div class="order-item-line"><span>${item.qty} × ${escapeHtml(item.name)}</span><span>${formatMoney(item.price*item.qty)}</span></div>`).join("")}</div><div class="order-card-foot"><strong>${formatMoney(order.total)}</strong><button class="button button-small ${next==="served"?"button-outline":"button-success"}" data-status="${order.id}" data-next="${next}">${action} <span>→</span></button></div></article>`;
  }).join(""):`<div class="empty-state">No active orders. New orders will appear here.</div>`;
}
function orderRow(order,includeAction) {
  const time=new Date(order.createdAt).toLocaleTimeString("en-IN",{hour:"2-digit",minute:"2-digit"});
  const items=order.items.map(item=>`${item.qty}× ${item.name}`).join(", ");
  const paid=order.paid;
  return `<tr><td>${escapeHtml(order.number)}</td><td>${time}</td><td>Table ${escapeHtml(order.table)}</td><td title="${escapeHtml(items)}">${escapeHtml(items.length>36?items.slice(0,33)+"…":items)}</td><td><span class="pay-tag ${order.payment==="Online"?"online":""}">${escapeHtml(order.payment)}</span></td><td>${formatMoney(order.total)}</td><td><span class="status-text ${paid?"":"unpaid"}">${paid?"Paid":"Payment due"}</span></td>${includeAction?`<td>${paid?"":`<button class="table-action" data-paid="${order.id}">Mark paid</button>`}</td>`:""}</tr>`;
}
function renderCounter() {
  const today=new Date().toDateString();
  const todayOrders=state.orders.filter(order=>new Date(order.createdAt).toDateString()===today);
  document.getElementById("counter-orders").textContent=todayOrders.length;
  document.getElementById("counter-cash").textContent=formatMoney(todayOrders.filter(order=>order.payment==="Cash"&&order.paid).reduce((sum,order)=>sum+order.total,0));
  document.getElementById("counter-online").textContent=formatMoney(todayOrders.filter(order=>order.payment==="Online").reduce((sum,order)=>sum+order.total,0));
  const filtered=state.orders.filter(order=>counterFilter==="all"||(counterFilter==="paid"?order.paid:!order.paid));
  document.getElementById("counter-rows").innerHTML=filtered.slice().reverse().map(order=>orderRow(order,true)).join("");
  document.getElementById("counter-empty").classList.toggle("hidden",filtered.length>0);
}
function renderAdmin() {
  const orders=state.orders;
  const revenue=orders.filter(order=>order.paid).reduce((sum,order)=>sum+order.total,0);
  document.getElementById("admin-revenue").textContent=formatMoney(revenue);
  document.getElementById("admin-orders").textContent=orders.length;
  document.getElementById("admin-average").textContent=formatMoney(orders.length?Math.round(orders.reduce((sum,order)=>sum+order.total,0)/orders.length):0);
  const averageRating=state.feedback.length?state.feedback.reduce((sum,item)=>sum+item.rating,0)/state.feedback.length:0;
  document.getElementById("admin-rating").textContent=state.feedback.length?averageRating.toFixed(1):"—";
  document.getElementById("admin-feedback-count").textContent=state.feedback.length?`${state.feedback.length} guest review${state.feedback.length===1?"":"s"}`:"No feedback yet";
  const popular={};
  orders.forEach(order=>order.items.forEach(item=>{if(!popular[item.id]){const dish=MENU.find(menuItem=>menuItem.id===item.id);popular[item.id]={qty:0,revenue:0,name:item.name,emoji:dish?.emoji||"🍽️",color:dish?.color||"#e8ecdf",photo:dish?.photo||""};}popular[item.id].qty+=item.qty;popular[item.id].revenue+=item.price*item.qty;}));
  const top=Object.entries(popular).sort((a,b)=>b[1].qty-a[1].qty).slice(0,4);
  document.getElementById("popular-dishes").innerHTML=top.length?top.map(([,data])=>`<div class="popular-row"><span class="popular-emoji ${data.photo?"has-photo":""}" style="background:${data.color}">${data.photo?`<img src="${data.photo}" alt="">`:escapeHtml(data.emoji)}</span><span class="popular-info"><b>${escapeHtml(data.name)}</b><small>${data.qty} ordered</small></span><span class="popular-total">${formatMoney(data.revenue)}</span></div>`).join(""):`<div class="table-empty">Popular dishes will show after your first order.</div>`;
  document.getElementById("menu-dish-count").textContent=`${MENU.length} dishes`;
  document.getElementById("menu-manager-list").innerHTML=MENU.map(item=>`<div class="menu-manager-row"><span class="popular-emoji ${item.photo?"has-photo":""}" style="background:${item.color}">${item.photo?`<img src="${item.photo}" alt="">`:escapeHtml(item.emoji)}</span><span class="popular-info"><b>${escapeHtml(item.name)}</b><small>${escapeHtml(item.category)}${item.veg?" · Vegetarian":" · Non-vegetarian"}</small></span><span class="popular-total">${formatMoney(item.price)}</span><button class="delete-dish-button" data-delete-dish="${escapeHtml(item.id)}" aria-label="Delete ${escapeHtml(item.name)}" title="Remove dish">Delete</button></div>`).join("");
  document.getElementById("feedback-list").innerHTML=state.feedback.length?state.feedback.slice().reverse().slice(0,3).map(item=>`<article class="feedback-entry"><div class="feedback-entry-head"><span class="feedback-stars">${"★".repeat(item.rating)}${"☆".repeat(5-item.rating)}</span><time>${new Date(item.createdAt).toLocaleDateString("en-IN",{day:"numeric",month:"short"})}</time></div><p>${escapeHtml(item.message)}</p><div class="feedback-author">${item.phone?escapeHtml(item.phone):"Guest"}${item.optIn?" · Opted in to offers":""}</div></article>`).join(""):`<div class="table-empty">Guest feedback will appear here.</div>`;
  document.getElementById("offer-subscribers").textContent=new Set(state.feedback.filter(item=>item.optIn&&item.phone).map(item=>item.phone)).size;
  const recent=orders.slice().reverse().slice(0,5);
  document.getElementById("admin-recent-orders").innerHTML=recent.map(order=>orderRow(order,false)).join("");
  document.getElementById("admin-empty").classList.toggle("hidden",recent.length>0);
}
async function saveHotelName(event) {
  event.preventDefault();
  const input=document.getElementById("hotel-name-input");
  const status=document.getElementById("hotel-name-status");
  const button=document.getElementById("save-hotel-name");
  const name=input.value.trim();
  if(!name||name.length>80){
    status.textContent="Enter a hotel name between 1 and 80 characters.";
    return;
  }
  button.disabled=true;
  status.textContent="";
  try{
    if(backend&&backend.enabled){
      if(!backendReady||staffRole!=="owner")throw new Error("Sign in as the owner to change the hotel name.");
      hotelName=await backend.updateHotelName(name);
    }else{
      const previousName=state.hotelName;
      state.hotelName=name;
      if(!saveState()){
        state.hotelName=previousName;
        throw new Error("Could not save the hotel name. Please check browser storage.");
      }
      hotelName=name;
    }
    renderHotelBrand();
    input.value=hotelName;
    status.textContent="Hotel name saved.";
    showToast("Hotel name updated.");
  }catch(error){
    console.error("Could not update the hotel name.",error);
    status.textContent=error.message||"Could not update the hotel name.";
  }finally{
    button.disabled=false;
  }
}
function changeView(view,updateHistory=true) {
  if(view==="owner")view="admin";
  if(backend&&backend.enabled&&view!=="customer"&&!canAccessView(view)){
    if(!staffRole){
      pendingView=view;
      document.getElementById("staff-login-modal").hidden=false;
    }else{
      showToast("Your staff account does not have access to that screen.");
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
  const items=Object.entries(cart).map(([id,qty])=>{const item=MENU.find(dish=>dish.id===id);return {id,name:item.name,price:item.price,qty};});
  if(!items.length)return;
  if(backend&&backend.enabled){
    if(!backendReady){showToast("The hotel server is not ready. Please try again shortly.");return;}
    try{
      const order=await backend.placeOrder(tableDisplay(),items,selectedPayment);
      state.orders.unshift(order);
      customerTrackedOrder=order;
      if(order.trackingToken){
        saveCustomerTrackingToken(order.trackingToken);
        startCustomerOrderTracking();
      }else{
        console.error("The order was placed without a tracking token.");
        customerTrackingError="Live order tracking is unavailable. Please ask hotel staff for an update.";
      }
      cart={};
      renderCart();
      renderAllViews();
      showToast(`Order ${order.number} sent to the kitchen!`);
    }catch(error){
      console.error("Could not place order.",error);
      showToast(error.message||"Could not send this order. Please ask hotel staff.");
    }
    return;
  }
  const subtotal=items.reduce((sum,item)=>sum+item.price*item.qty,0);
  const order={id:`${Date.now()}-${Math.random().toString(36).slice(2,7)}`,number:`MH-${String(state.orders.length+1).padStart(3,"0")}`,table:tableDisplay(),items,subtotal,tax:Math.round(subtotal*.05),total:subtotal+Math.round(subtotal*.05),payment:selectedPayment,paid:false,status:"new",createdAt:new Date().toISOString()};
  state.orders.push(order);
  customerTrackedOrder=order;
  saveState();
  cart={};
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
function openDishModal() {
  const categories=[...new Set(MENU.map(item=>item.category))];
  document.getElementById("dish-categories").innerHTML=categories.map(category=>`<option value="${escapeHtml(category)}"></option>`).join("");
  clearDishPreview();
  document.getElementById("dish-form").reset();
  document.getElementById("dish-veg").checked=true;
  document.getElementById("dish-photo-preview").hidden=true;
  document.getElementById("dish-photo-preview-image").removeAttribute("src");
  document.getElementById("dish-photo-name").textContent="";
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
  if(!name||!category||!Number.isFinite(price)||price<=0){showToast("Enter a dish name, category and valid price.");return;}
  const photoFile=document.getElementById("dish-photo").files[0];
  if(photoFile&&(!["image/jpeg","image/png","image/webp"].includes(photoFile.type)||photoFile.size>8*1024*1024)){showToast("Choose a JPG, PNG or WebP image smaller than 8 MB.");return;}
  let photo="";
  if(photoFile){
    try { photo=await compressDishPhoto(photoFile); }
    catch(error) { console.error("Could not process dish photo.",error); showToast("Could not read this photo. Try another image."); return; }
    if(photo.length>1400000){showToast("This photo is too large after compression. Choose a smaller image.");return;}
  }
  let dish={id:`dish-${Date.now()}`,name,description:description||`Freshly prepared at ${hotelName}.`,price,category,emoji:document.getElementById("dish-emoji").value.trim()||"🍽️",photo,color:"#e8ecdf",veg:document.getElementById("dish-veg").checked};
  if(backend&&backend.enabled){
    if(!backendReady||staffRole!=="owner"||!staffUser){showToast("Sign in as the owner to update the menu.");return;}
    try{
      dish=await backend.addDish({...dish,ownerId:staffUser.id},photo);
    }catch(error){
      console.error("Could not add menu item to Supabase.",error);
      showToast(error.message||"Could not save this dish to the hotel menu.");
      return;
    }
  }
  state.addedDishes.push(dish);
  MENU.push(dish);
  if(!saveState()){state.addedDishes.pop();MENU.pop();return;}
  renderCategories();
  renderMenu();
  renderAdmin();
  document.getElementById("dish-modal").hidden=true;
  clearDishPreview();
  document.getElementById("dish-photo-preview").hidden=true;
  document.getElementById("dish-photo-name").textContent="";
  showToast(`${name} added to the customer menu.`);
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
  const rows=[["Order no","Date","Table","Items","Payment","Total","Paid","Status"],...state.orders.map(order=>[order.number,new Date(order.createdAt).toLocaleString("en-IN"),order.table,order.items.map(item=>`${item.qty}x ${item.name}`).join("; "),order.payment,order.total,order.paid?"Yes":"No",orderStatusLabel(order.status)])];
  const csv=rows.map(row=>row.map(value=>`"${String(value).replace(/"/g,'""')}"`).join(",")).join("\r\n");
  const link=document.createElement("a");link.href=URL.createObjectURL(new Blob([csv],{type:"text/csv;charset=utf-8"}));link.download="mehfil-orders.csv";link.click();URL.revokeObjectURL(link.href);
}
function showOfferContacts() {
  const contacts=[...new Set(state.feedback.filter(item=>item.optIn&&item.phone).map(item=>item.phone))];
  if(!contacts.length){showToast("No guests have opted in to offers yet.");return;}
  alert(`Offer contacts (${contacts.length})\n\n${contacts.join("\n")}\n\nContact them only about the offers they agreed to receive.`);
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
  document.getElementById("menu-grid").addEventListener("click",event=>{const button=event.target.closest("[data-add]");if(!button)return;cart[button.dataset.add]=(cart[button.dataset.add]||0)+1;renderCart();});
  document.getElementById("cart-items").addEventListener("click",event=>{const button=event.target.closest("[data-qty]");if(!button)return;const id=button.dataset.qty;cart[id]=(cart[id]||0)+Number(button.dataset.delta);if(cart[id]<=0)delete cart[id];renderCart();});
  document.querySelectorAll(".payment-option").forEach(button=>button.addEventListener("click",()=>{selectedPayment=button.dataset.payment;document.querySelectorAll(".payment-option").forEach(option=>option.classList.toggle("selected",option===button));}));
  document.getElementById("place-order").addEventListener("click",placeOrder);
  document.getElementById("special-button").addEventListener("click",()=>{if(!MENU.some(item=>item.id==="butter-chicken")){showToast("Today's special is currently unavailable.");return;}cart["butter-chicken"]=(cart["butter-chicken"]||0)+1;renderCart();document.getElementById("menu-grid").scrollIntoView({behavior:"smooth",block:"center"});showToast("Chef's special added to your order.");});
  document.getElementById("table-link-button").addEventListener("click",async()=>{const url=new URL(location.href);url.searchParams.set("table",tableNumber);url.searchParams.set("view","customer");try{await navigator.clipboard.writeText(url.href);showToast("Table menu link copied. Use it to create this table's QR.");}catch(error){showToast(url.href);}});
  document.getElementById("qr-table-number").addEventListener("input",updateOwnerTableUrl);
  document.getElementById("copy-qr-table-url").addEventListener("click",async()=>{updateOwnerTableUrl();const url=document.getElementById("qr-table-url").value;if(!url){showToast("Enter a valid table number.");return;}try{await navigator.clipboard.writeText(url);showToast("Table link copied. Create a QR code from this link.");}catch(error){showToast(url);}});
  document.getElementById("feedback-open").addEventListener("click",openFeedback);
  document.querySelectorAll("[data-close-modal]").forEach(button=>button.addEventListener("click",()=>{const modal=button.closest(".modal-backdrop");modal.hidden=true;if(modal.id==="dish-modal")clearDishPreview();}));
  document.getElementById("feedback-modal").addEventListener("click",event=>{if(event.target.id==="feedback-modal")closeFeedback();});
  document.getElementById("dish-modal").addEventListener("click",event=>{if(event.target.id==="dish-modal"){event.currentTarget.hidden=true;clearDishPreview();}});
  document.getElementById("add-dish-button").addEventListener("click",openDishModal);
  document.getElementById("menu-manager-list").addEventListener("click",event=>{const button=event.target.closest("[data-delete-dish]");if(button)removeDish(button.dataset.deleteDish);});
  document.getElementById("dish-photo").addEventListener("change",event=>{
    const file=event.target.files[0];
    if(!file)return;
    if(!["image/jpeg","image/png","image/webp"].includes(file.type)||file.size>8*1024*1024){event.target.value="";showToast("Choose a JPG, PNG or WebP image smaller than 8 MB.");return;}
    clearDishPreview();
    dishPreviewUrl=URL.createObjectURL(file);
    document.getElementById("dish-photo-preview-image").src=dishPreviewUrl;
    document.getElementById("dish-photo-name").textContent=file.name;
    document.getElementById("dish-photo-preview").hidden=false;
  });
  document.getElementById("dish-form").addEventListener("submit",addDish);
  document.getElementById("hotel-name-form").addEventListener("submit",saveHotelName);
  document.getElementById("staff-auth-button").addEventListener("click",()=>staffRole?signOutStaff():document.getElementById("staff-login-modal").hidden=false);
  document.getElementById("staff-login-form").addEventListener("submit",loginStaff);
  document.getElementById("rating-stars").addEventListener("click",event=>{const button=event.target.closest("[data-rating]");if(!button)return;selectedRating=Number(button.dataset.rating);updateRating();});
  document.getElementById("feedback-form").addEventListener("submit",submitFeedback);
  document.getElementById("kitchen-orders").addEventListener("click",async event=>{const button=event.target.closest("[data-status]");if(!button)return;const order=state.orders.find(item=>item.id===button.dataset.status);if(!order)return;if(backend&&backend.enabled){try{const updated=await backend.updateOrderStatus(order.id,button.dataset.next);state.orders=state.orders.map(item=>item.id===updated.id?updated:item);renderAllViews();}catch(error){console.error("Could not update kitchen order.",error);showToast(error.message||"Could not update order status.");}return;}order.status=button.dataset.next;saveState();renderAllViews();});
  document.getElementById("counter-rows").addEventListener("click",async event=>{const button=event.target.closest("[data-paid]");if(!button)return;const order=state.orders.find(item=>item.id===button.dataset.paid);if(!order)return;if(backend&&backend.enabled){try{const updated=await backend.markOrderPaid(order.id);state.orders=state.orders.map(item=>item.id===updated.id?updated:item);renderAllViews();showToast(`${order.number} marked as paid.`);}catch(error){console.error("Could not mark order paid.",error);showToast(error.message||"Could not update payment status.");}return;}order.paid=true;saveState();renderAllViews();showToast(`${order.number} marked as paid.`);});
  document.querySelectorAll(".filter-pill").forEach(button=>button.addEventListener("click",()=>{counterFilter=button.dataset.filter;document.querySelectorAll(".filter-pill").forEach(item=>item.classList.toggle("active",item===button));renderCounter();}));
  document.getElementById("export-orders").addEventListener("click",downloadOrders);
  document.getElementById("offer-contacts").addEventListener("click",showOfferContacts);
  document.getElementById("all-feedback").addEventListener("click",()=>showToast(state.feedback.length?`${state.feedback.length} feedback entries are saved in the owner dashboard.`:"No feedback received yet."));
  document.querySelectorAll("[data-open-view]").forEach(button=>button.addEventListener("click",()=>changeView(button.dataset.openView)));
  window.addEventListener("popstate",()=>changeView(viewFromUrl(),false));
  window.addEventListener("storage",event=>{if((!backend||!backend.enabled)&&event.key===STORAGE_KEY){state=loadState();hotelName=state.hotelName;MENU=[...DEFAULT_MENU.filter(item=>!state.removedDishIds.includes(item.id)),...state.addedDishes];Object.keys(cart).forEach(id=>{if(!MENU.some(item=>item.id===id))delete cart[id];});if(!MENU.some(item=>item.category===selectedCategory))selectedCategory="All";renderHotelBrand();renderCategories();renderMenu();renderCart();renderAllViews();}});
}
init();
