import { createClient } from "npm:@supabase/supabase-js@2";
const corsHeaders={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS"};
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...corsHeaders,"Content-Type":"application/json"}});
Deno.serve(async(req:Request)=>{
  if(req.method==="OPTIONS") return new Response("ok",{headers:corsHeaders});
  if(req.method!=="POST") return json({error:"Method not allowed"},405);
  const authHeader=req.headers.get("Authorization")??"",token=authHeader.replace(/^Bearer\s+/i,"");
  if(!token||token===authHeader) return json({error:"Authentication required"},401);
  const url=Deno.env.get("SUPABASE_URL"),serviceKey=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if(!url||!serviceKey) return json({error:"Server configuration unavailable"},500);
  const admin=createClient(url,serviceKey,{auth:{autoRefreshToken:false,persistSession:false}});
  const {data:authData,error:authError}=await admin.auth.getUser(token);
  if(authError||!authData.user) return json({error:"Invalid session"},401);
  let body:{tenant_id?:string;search_email?:string}; try{body=await req.json();}catch{return json({error:"Invalid JSON body"},400);}
  const tenantId=String(body.tenant_id??""),searchEmail=body.search_email==null?null:String(body.search_email).trim();
  const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  if(!uuid.test(tenantId)) return json({error:"Valid tenant_id is required"},400);
  if(searchEmail!==null&&(searchEmail.length>254||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(searchEmail))) return json({error:"Valid search_email is required"},400);
  const {data,error}=await admin.rpc("nexus_list_group_users",{p_tenant_id:tenantId,p_actor_user_id:authData.user.id,p_search_email:searchEmail});
  if(error){const denied=error.code==="42501";return json({error:denied?"Insufficient permissions":"Users could not be loaded"},denied?403:400);}
  const userIds=(data?.users??[]).map((item:{user_id:string})=>item.user_id);
  let aliases:Record<string,{login_name?:string;status?:string}>={};
  if(userIds.length){
    const {data:aliasData,error:aliasError}=await admin.rpc("nexus_get_user_login_aliases",{p_tenant_id:tenantId,p_user_ids:userIds});
    if(aliasError) return json({error:"User login details could not be loaded"},500);
    aliases=aliasData??{};
  }
  const users=(data?.users??[]).map((item:Record<string,unknown>)=>{
    const alias=aliases[String(item.user_id)];
    return {...item,login_name:alias?.login_name??null,email:alias?.login_name?null:item.email,account_status:alias?.status??null};
  });
  return json({success:true,scope:data?.scope??"company",companies:data?.companies??[],users,candidates:data?.candidates??[]});
});