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
    return {id:row.id,name:row.name,description:row.description,price:row.price,category:row.category,emoji:row.emoji,color:"#e8ecdf",veg:row.is_vegetarian,photo,photoPath:row.photo_path||""};
  }
  function toOrder(row) {
    return {id:row.id,trackingToken:row.tracking_token,number:row.order_number,table:row.table_number,items:row.items,subtotal:row.subtotal,tax:row.tax,total:row.total,payment:row.payment_method,paid:row.payment_received,status:row.status,createdAt:row.created_at};
  }
  function toFeedback(row) {
    return {id:row.id,rating:row.rating,message:row.message,phone:row.phone||"",optIn:row.opted_in,createdAt:row.created_at};
  }

  window.hotelBackend = {
    enabled:true,
    client,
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
    async loadMenu() {
      const {data,error}=await client.from("menu_items").select("*").eq("is_available",true).order("category").order("name");
      if(error)throw error;
      return data.map(toMenuItem);
    },
    async loadOrders() {
      const {data,error}=await client.from("orders").select("*").order("created_at",{ascending:false});
      if(error)throw error;
      return data.map(toOrder);
    },
    async loadFeedback() {
      const {data,error}=await client.from("feedback").select("*").order("created_at",{ascending:false});
      if(error)throw error;
      return data.map(toFeedback);
    },
    async loadHotelName() {
      const {data,error}=await client.from("hotel_settings").select("name").eq("id","main").single();
      if(error)throw error;
      return data.name;
    },
    async updateHotelName(name) {
      const {data,error}=await client.from("hotel_settings").update({name}).eq("id","main").select("name").single();
      if(error)throw error;
      return data.name;
    },
    async placeOrder(table,items,payment) {
      const {data,error}=await client.rpc("place_order",{p_table_number:table,p_items:items.map(item=>({id:item.id,qty:item.qty})),p_payment_method:payment});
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
        emoji:dish.emoji,photo_path:photoPath,is_vegetarian:dish.veg
      }).select("*").single();
      if(error){
        if(photoPath)await client.storage.from("dish-photos").remove([photoPath]);
        throw error;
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
        .on("postgres_changes",{event:"*",schema:"public",table:"menu_items"},onChange)
        .on("postgres_changes",{event:"*",schema:"public",table:"hotel_settings"},onChange);
      if(includeStaffData){
        channel=channel
          .on("postgres_changes",{event:"*",schema:"public",table:"orders"},onChange)
          .on("postgres_changes",{event:"*",schema:"public",table:"feedback"},onChange);
      }
      return channel.subscribe((status,error)=>{
          if(status==="CHANNEL_ERROR"||status==="TIMED_OUT")console.error("Supabase realtime subscription failed.",status,error);
        });
    }
  };
})();
