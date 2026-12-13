import { createClient } from "npm:@supabase/supabase-js@2";
const corsHeaders={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS"};
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...corsHeaders,"Content-Type":"application/json"}});
Deno.serve(async(req:Request)=>{
  if(req.method==="OPTIONS") return new Response("ok",{headers:corsHeaders});
  if(req.method!=="POST") return json({error:"Method not allowed"},405);
  const token=(req.headers.get("Authorization")??"").replace(/^Bearer\s+/i,"");
  if(!token) return json({error:"Authentication required"},401);
  const url=Deno.env.get("SUPABASE_URL"),serviceKey=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if(!url||!serviceKey) return json({error:"Server configuration unavailable"},500);
  const admin=createClient(url,serviceKey,{auth:{autoRefreshToken:false,persistSession:false}});
  const {data:authData,error:authError}=await admin.auth.getUser(token);
  if(authError||!authData.user) return json({error:"Invalid session"},401);
  let body:{action?:string};try{body=await req.json();}catch{return json({error:"Invalid JSON body"},400);}
  if(body.action==="status"){
    const {data,error}=await admin.rpc("nexus_get_my_login_security_state",{p_user_id:authData.user.id});
    if(error) return json({error:"Account security status unavailable"},500);
    return json({success:true,must_change_password:data===true});
  }
  if(body.action==="complete"){
    const {data,error}=await admin.rpc("nexus_complete_username_first_login",{p_user_id:authData.user.id});
    if(error) return json({error:"Could not complete first login"},500);
    return json({success:true,completed:data===true});
  }
  return json({error:"Unsupported action"},400);
});