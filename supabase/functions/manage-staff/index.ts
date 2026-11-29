import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, x-client-info, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function respond(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function validRole(role: unknown): role is "owner" | "kitchen" | "cashier" {
  return role === "owner" || role === "kitchen" || role === "cashier";
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (request.method !== "POST") return respond(405, { error: "POST is required." });

  const authorization = request.headers.get("Authorization");
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!authorization?.startsWith("Bearer ")) return respond(401, { error: "A valid signed-in staff session is required." });
  if (!supabaseUrl || !anonKey || !serviceRoleKey) return respond(500, { error: "Staff management secrets are not configured." });

  const callerClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const { data: { user }, error: userError } = await callerClient.auth.getUser(authorization.slice(7));
  if (userError || !user) return respond(401, { error: "Your session is invalid or expired." });

  const { data: callerMembership, error: membershipError } = await adminClient
    .from("staff_members")
    .select("role")
    .eq("user_id", user.id)
    .maybeSingle();
  if (membershipError) return respond(500, { error: "Could not verify staff permissions." });
  if (callerMembership?.role !== "owner") return respond(403, { error: "Owner access required." });

  let body: Record<string, unknown>;
  try {
    const parsed: unknown = await request.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return respond(400, { error: "A JSON object is required." });
    }
    body = parsed as Record<string, unknown>;
  } catch {
    return respond(400, { error: "A JSON request body is required." });
  }

  const action = body.action;
  if (action === "list") {
    const { data: members, error } = await adminClient
      .from("staff_members")
      .select("user_id,role,created_at")
      .order("created_at");
    if (error) return respond(500, { error: "Could not load staff members." });
    const staff = [];
    for (const member of members || []) {
      const { data, error: userLookupError } = await adminClient.auth.admin.getUserById(member.user_id);
      if (userLookupError) return respond(500, { error: "Could not load a staff account." });
      staff.push({
        user_id: member.user_id,
        role: member.role,
        created_at: member.created_at,
        email: data.user?.email || "",
      });
    }
    return respond(200, { staff });
  }

  if (action === "invite") {
    const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    const role = body.role;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254 || !validRole(role)) {
      return respond(400, { error: "Enter a valid email address and staff role." });
    }
    const { data: existingMembers, error: listError } = await adminClient
      .from("staff_members")
      .select("user_id,role")
      .limit(1000);
    if (listError) return respond(500, { error: "Could not check existing staff access." });

    let authUser = null;
    for (let page = 1; !authUser; page++) {
      const { data, error: usersError } = await adminClient.auth.admin.listUsers({ page, perPage: 1000 });
      if (usersError) return respond(500, { error: "Could not check existing accounts." });
      authUser = data.users.find((candidate) => candidate.email?.toLowerCase() === email) || null;
      if (authUser || data.users.length < 1000) break;
    }

    let invited = false;
    if (!authUser) {
      const { data, error: inviteError } = await adminClient.auth.admin.inviteUserByEmail(email);
      if (inviteError) return respond(400, { error: inviteError.message });
      authUser = data.user;
      invited = true;
    }
    if (!authUser) return respond(500, { error: "The account was not returned by Supabase Auth." });

    const alreadyStaff = (existingMembers || []).some((member) => member.user_id === authUser.id);
    if (alreadyStaff) return respond(409, { error: "This account already has staff access." });
    const { error: insertError } = await adminClient.from("staff_members").insert({
      user_id: authUser.id,
      role,
    });
    if (insertError) return respond(500, { error: "The account was invited but could not be assigned a staff role. Retry after checking the staff list." });
    return respond(200, { invited, email, role });
  }

  if (action === "set-role" || action === "remove") {
    const userId = typeof body.userId === "string" ? body.userId : "";
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(userId)) {
      return respond(400, { error: "A valid staff user ID is required." });
    }
    const { data: target, error: targetError } = await adminClient
      .from("staff_members")
      .select("user_id,role")
      .eq("user_id", userId)
      .maybeSingle();
    if (targetError) return respond(500, { error: "Could not verify the selected staff member." });
    if (!target) return respond(404, { error: "Staff member not found." });
    if (target.user_id === user.id) return respond(400, { error: "You cannot change or remove your own owner access." });

    if (target.role === "owner" && (action === "remove" || body.role !== "owner")) {
      const { count, error: ownerCountError } = await adminClient
        .from("staff_members")
        .select("user_id", { count: "exact", head: true })
        .eq("role", "owner");
      if (ownerCountError) return respond(500, { error: "Could not verify the remaining owner accounts." });
      if ((count || 0) <= 1) return respond(400, { error: "At least one owner account must remain." });
    }

    if (action === "remove") {
      const { error } = await adminClient.from("staff_members").delete().eq("user_id", userId);
      if (error) return respond(500, { error: "Could not remove staff access." });
      return respond(200, { removed: true });
    }

    const role = body.role;
    if (!validRole(role)) return respond(400, { error: "Choose a valid staff role." });
    const { error } = await adminClient.from("staff_members").update({ role }).eq("user_id", userId);
    if (error) return respond(500, { error: "Could not update the staff role." });
    return respond(200, { updated: true, role });
  }

  return respond(400, { error: "Unknown staff management action." });
});
