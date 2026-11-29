(function () {
  const config = window.HOTEL_BACKEND_CONFIG;
  const sdk = window.supabase;
  if (!config || !config.supabaseUrl || !config.publishableKey) {
    window.hotelBackend = {enabled:false};
    return;
  }
  if (!sdk || !sdk.createClient) {
    window.hotelBackend = {enabled:true,unavailable:true};
    return;
  }

  const client = sdk.createClient(config.supabaseUrl, config.publishableKey);
  function toMenuItem(row) {
    const photo = row.photo_path ? client.storage.from("dish-photos").getPublicUrl(row.photo_path).data.publicUrl : "";
    return {id:row.id,name:row.name,description:row.description,price:row.price,category:row.category,emoji:row.emoji,color:"#e8ecdf",veg:row.is_vegetarian,available:row.is_available,photo,photoPath:row.photo_path||"",sortOrder:row.sort_order||0};
  }
  function toOrder(row) {
    return {id:row.id,trackingToken:row.tracking_token,number:row.order_number,table:row.table_number,customerName:row.customer_name||"Guest",items:row.items,subtotal:row.subtotal,discount:row.discount_amount||0,tax:row.tax,total:row.total,payment:row.payment_method,paid:row.payment_received,status:row.status,archivedAt:row.archived_at||null,createdAt:row.created_at};
  }
  function toFeedback(row) {
    return {id:row.id,rating:row.rating,message:row.message,phone:row.phone||"",optIn:row.opted_in,createdAt:row.created_at};
  }

  window.hotelBackend = {
    enabled:true,
    client,
    fromMenuRow:toMenuItem,
    fromOrderRow:toOrder,
    fromFeedbackRow:toFeedback,
    async getSessionRole() {
      const {data:{session},error:sessionError}=await client.auth.getSession();
      if(sessionError)throw sessionError;
      if(!session)return null;
      const {data,error}=await client.from("staff_members").select("role").eq("user_id",session.user.id).maybeSingle();
      if(error)throw error;
      return {user:session.user,role:data?data.role:null};
    },
    async signIn(email,password) {
      const {data,error}=await client.auth.signInWithPassword({email,password});
      if(error)throw error;
      return data.user;
    },
    async signOut() {
      const {error}=await client.auth.signOut();
      if(error)throw error;
    },
    async manageStaff(action,details={}) {
      const {data,error}=await client.functions.invoke("manage-staff",{body:{action,...details}});
      if(error){
        if(error.context&&typeof error.context.json==="function"){
          const response=await error.context.json();
          if(response&&response.error)throw new Error(response.error);
        }
        throw error;
      }
      return data;
    },
    async loadMenu() {
      const {data,error}=await client.from("menu_items").select("*").order("category").order("sort_order").order("name");
      if(error)throw error;
      return data.map(toMenuItem);
    },
    async loadMenuCategories() {
      const {data,error}=await client.from("menu_categories").select("name,sort_order").order("sort_order").order("name");
      if(error)throw error;
      return data.map(category=>({name:category.name,sortOrder:category.sort_order}));
    },
    async reorderMenuCategories(categories) {
      const {error}=await client.rpc("reorder_menu_categories",{p_categories:categories});
      if(error)throw error;
    },
    async reorderMenuItems(category,itemIds) {
      const {error}=await client.rpc("reorder_menu_items",{p_category:category,p_item_ids:itemIds});
      if(error)throw error;
    },
    async loadSalesReport(period) {
      const {data,error}=await client.rpc("get_sales_report",{p_period:period});
      if(error)throw error;
      return data;
    },
    async loadOrders(before=null) {
      let query=client.from("orders").select("*").order("created_at",{ascending:false}).limit(100);
      if(before){
        query=query.lt("created_at",before);
      }else{
        query=query.gte("created_at",new Date(Date.now()-7*24*60*60*1000).toISOString());
      }
      const {data,error}=await query;
      if(error)throw error;
      return {orders:data.map(toOrder),hasMore:data.length===100};
    },
    async loadOrderAnalytics() {
      const {data,error}=await client.rpc("get_order_analytics");
      if(error)throw error;
      return data;
    },
    async loadFeedback() {
      const {data,error}=await client.from("feedback").select("*").order("created_at",{ascending:false});
      if(error)throw error;
      return data.map(toFeedback);
    },
    async loadOffers(includeInactive=false) {
      let query=client.from("offers").select("*");
      if(!includeInactive){
        const parts=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Kolkata",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date());
        const values=Object.fromEntries(parts.map(part=>[part.type,part.value]));
        const today=`${values.year}-${values.month}-${values.day}`;
        query=query.eq("status","active").lte("start_date",today).gte("end_date",today);
      }
      const {data,error}=await query.order("created_at",{ascending:false});
      if(error)throw error;
      return data;
    },
    async addOffer(offer,bannerFile) {
      let bannerPath=null;
      let bannerImage=null;
      if(bannerFile){
        const {data:{user},error:userError}=await client.auth.getUser();
        if(userError)throw userError;
        if(!user)throw new Error("Sign in as the owner to upload offer banners.");
        bannerPath=`${user.id}/${crypto.randomUUID()}.${bannerFile.type==="image/png"?"png":bannerFile.type==="image/webp"?"webp":"jpg"}`;
        const {error:uploadError}=await client.storage.from("offer-banners").upload(bannerPath,bannerFile,{contentType:bannerFile.type,upsert:false});
        if(uploadError)throw uploadError;
        bannerImage=client.storage.from("offer-banners").getPublicUrl(bannerPath).data.publicUrl;
      }
      const {data,error}=await client.from("offers").insert({
        title:offer.title,
        description:offer.description,
        discount_type:offer.discount_type,
        discount_value:offer.discount_value,
        banner_image:bannerImage,
        start_date:offer.start_date,
        end_date:offer.end_date,
        status:offer.status
      }).select("*").single();
      if(error){
        if(bannerPath){
          const {error:removeError}=await client.storage.from("offer-banners").remove([bannerPath]);
          if(removeError)console.error("Offer was not saved and its uploaded banner could not be removed.",removeError);
        }
        throw error;
      }
      return data;
    },
    async updateOfferStatus(id,status) {
      const {data,error}=await client.from("offers").update({status}).eq("id",id).select("*").single();
      if(error)throw error;
      return data;
    },
    async loadHotelSettings() {
      const {data,error}=await client.from("hotel_settings").select("name,opens_at,closes_at,accepting_orders,upi_id,upi_qr_url").eq("id","main").single();
      if(error)throw error;
      return data;
    },
    async updateHotelSettings(settings) {
      const {data,error}=await client.from("hotel_settings").update(settings).eq("id","main").select("name,opens_at,closes_at,accepting_orders,upi_id,upi_qr_url").single();
      if(error)throw error;
      return data;
    },
    async placeOrder(table,items,payment,customerName) {
      const {data,error}=await client.rpc("place_order",{p_table_number:table,p_items:items.map(item=>({id:item.id,qty:item.qty})),p_payment_method:payment,p_customer_name:customerName});
      if(error)throw error;
      return toOrder(data);
    },
    async getOrderStatus(trackingToken) {
      const {data,error}=await client.rpc("get_order_status",{p_tracking_token:trackingToken});
      if(error)throw error;
      const row=Array.isArray(data)?data[0]:data;
      if(!row)throw new Error("Order status could not be found.");
      return {number:row.order_number,table:row.table_number,status:row.status};
    },
    async getCustomerOrderHistory(trackingTokens) {
      const {data,error}=await client.rpc("get_customer_order_history",{p_tracking_tokens:trackingTokens});
      if(error)throw error;
      return (data||[]).map(toOrder);
    },
    async cancelCustomerOrder(trackingToken) {
      const {data,error}=await client.rpc("cancel_customer_order",{p_tracking_token:trackingToken});
      if(error)throw error;
      return toOrder(data);
    },
    async cancelKitchenOrder(id) {
      const {data,error}=await client.rpc("cancel_kitchen_order",{p_order_id:id});
      if(error)throw error;
      return toOrder(data);
    },
    async updateOrderStatus(id,status) {
      const {data,error}=await client.rpc("update_order_status",{p_order_id:id,p_status:status});
      if(error)throw error;
      return toOrder(data);
    },
    async markOrderPaid(id) {
      const {data,error}=await client.rpc("mark_order_paid",{p_order_id:id});
      if(error)throw error;
      return toOrder(data);
    },
    async archiveCompletedOrders() {
      const {error}=await client.rpc("archive_completed_orders");
      if(error)throw error;
    },
    async submitFeedback(feedback) {
      const {error}=await client.rpc("submit_feedback",{
        p_rating:feedback.rating,
        p_message:feedback.message,
        p_phone:feedback.phone||null,
        p_opted_in:feedback.optIn
      });
      if(error)throw error;
    },
    async addDish(dish,photoDataUrl) {
      const {data:categoryRows,error:categoryError}=await client.from("menu_categories").select("name,sort_order").order("sort_order",{ascending:false}).limit(1);
      if(categoryError)throw categoryError;
      const {error:ensureCategoryError}=await client.from("menu_categories").upsert(
        {name:dish.category,sort_order:(categoryRows[0]?categoryRows[0].sort_order:-1)+1},
        {onConflict:"name",ignoreDuplicates:true}
      );
      if(ensureCategoryError)throw ensureCategoryError;
      const {data:positionRows,error:positionError}=await client.from("menu_items").select("sort_order").eq("category",dish.category).order("sort_order",{ascending:false}).limit(1);
      if(positionError)throw positionError;
      let photoPath=null;
      if(photoDataUrl){
        const response=await fetch(photoDataUrl);
        const image=await response.blob();
        photoPath=`${dish.ownerId}/${crypto.randomUUID()}.jpg`;
        const {error:uploadError}=await client.storage.from("dish-photos").upload(photoPath,image,{contentType:"image/jpeg",upsert:false});
        if(uploadError)throw uploadError;
      }
      const {data,error}=await client.from("menu_items").insert({
        id:dish.id,name:dish.name,description:dish.description,price:dish.price,category:dish.category,
        emoji:dish.emoji,photo_path:photoPath,is_vegetarian:dish.veg,is_available:dish.available!==false,
        sort_order:(positionRows[0]?positionRows[0].sort_order:-1)+1
      }).select("*").single();
      if(error){
        if(photoPath){
          const {error:removeError}=await client.storage.from("dish-photos").remove([photoPath]);
          if(removeError)console.error("Dish was not saved and its uploaded photo could not be removed.",removeError);
        }
        throw error;
      }
      return toMenuItem(data);
    },
    async updateDish(dish,previousCategory,photoDataUrl="",removePhoto=false,ownerId="") {
      let photoPath=dish.photoPath||null;
      const oldPhotoPath=dish.photoPath||null;
      const {data:categoryRows,error:categoryError}=await client.from("menu_categories").select("name,sort_order").order("sort_order",{ascending:false}).limit(1);
      if(categoryError)throw categoryError;
      const {error:ensureCategoryError}=await client.from("menu_categories").upsert(
        {name:dish.category,sort_order:(categoryRows[0]?categoryRows[0].sort_order:-1)+1},
        {onConflict:"name",ignoreDuplicates:true}
      );
      if(ensureCategoryError)throw ensureCategoryError;
      let sortOrder=dish.sortOrder||0;
      if(previousCategory!==dish.category){
        const {data:positionRows,error:positionError}=await client.from("menu_items").select("sort_order").eq("category",dish.category).order("sort_order",{ascending:false}).limit(1);
        if(positionError)throw positionError;
        sortOrder=(positionRows[0]?positionRows[0].sort_order:-1)+1;
      }
      if(photoDataUrl){
        const response=await fetch(photoDataUrl);
        const image=await response.blob();
        photoPath=`${ownerId}/${crypto.randomUUID()}.jpg`;
        const {error:uploadError}=await client.storage.from("dish-photos").upload(photoPath,image,{contentType:"image/jpeg",upsert:false});
        if(uploadError)throw uploadError;
      }else if(removePhoto){
        photoPath=null;
      }
      const updates={
        name:dish.name,
        description:dish.description,
        price:dish.price,
        category:dish.category,
        is_available:dish.available,
        sort_order:sortOrder,
        photo_path:photoPath
      };
      const {data,error}=await client.from("menu_items").update(updates).eq("id",dish.id).select("*").single();
      if(error){
        if(photoDataUrl&&photoPath){
          const {error:removeError}=await client.storage.from("dish-photos").remove([photoPath]);
          if(removeError)console.error("Dish update failed and its new photo could not be removed.",removeError);
        }
        throw error;
      }
      if(oldPhotoPath&&oldPhotoPath!==photoPath){
        const {error:removeError}=await client.storage.from("dish-photos").remove([oldPhotoPath]);
        if(removeError)console.error("Dish was updated but its previous photo could not be removed.",removeError);
      }
      return toMenuItem(data);
    },
    async removeDish(dish) {
      const {error}=await client.from("menu_items").delete().eq("id",dish.id);
      if(error)throw error;
      if(dish.photoPath){
        const {error:removeError}=await client.storage.from("dish-photos").remove([dish.photoPath]);
        if(removeError)console.error("Dish removed but its stored photo could not be deleted.",removeError);
      }
    },
    subscribe(onChange,includeStaffData) {
      let channel=client.channel("hotel-live-updates")
        .on("postgres_changes",{event:"*",schema:"public",table:"menu_items"},payload=>onChange("menu_items",payload))
        .on("postgres_changes",{event:"*",schema:"public",table:"menu_categories"},payload=>onChange("menu_categories",payload))
        .on("postgres_changes",{event:"*",schema:"public",table:"hotel_settings"},payload=>onChange("hotel_settings",payload))
        .on("postgres_changes",{event:"*",schema:"public",table:"offers"},payload=>onChange("offers",payload));
      if(includeStaffData){
        channel=channel
          .on("postgres_changes",{event:"*",schema:"public",table:"orders"},payload=>onChange("orders",payload))
          .on("postgres_changes",{event:"*",schema:"public",table:"feedback"},payload=>onChange("feedback",payload));
      }
      return channel.subscribe((status,error)=>{
          if(status==="CHANNEL_ERROR"||status==="TIMED_OUT")console.error("Supabase realtime subscription failed.",status,error);
        });
    }
  };
})();
