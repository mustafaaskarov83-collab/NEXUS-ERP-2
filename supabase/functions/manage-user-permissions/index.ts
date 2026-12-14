import { createClient } from "npm:@supabase/supabase-js@2";
const corsHeaders={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS"};
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...corsHeaders,"Content-Type":"application/json"}});
Deno.serve(async(req:Request)=>{
  if(req.method==="OPTIONS") return new Response("ok",{headers:corsHeaders});
  if(req.method!=="POST") return json({error:"Method not allowed"},405);
  const authHeader=req.headers.get("Authorization")??"",token=authHeader.replace(/^Bearer\s+/i,"");
  if(!token||token===authHeader) return json({error:"Authentication required"},401);
  const url=Deno.env.get("SUPABASE_URL"),key=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if(!url||!key) return json({error:"Server configuration unavailable"},500);
  const admin=createClient(url,key,{auth:{autoRefreshToken:false,persistSession:false}});
  const {data:authData,error:authError}=await admin.auth.getUser(token);
  if(authError||!authData.user) return json({error:"Invalid session"},401);
  let body:{tenant_id?:string;user_id?:string;company_id?:string;permission_code?:string;action?:string};
  try{body=await req.json();}catch{return json({error:"Invalid JSON body"},400);}
  const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  const tenantId=String(body.tenant_id??""),userId=String(body.user_id??""),companyId=String(body.company_id??"");
  const action=String(body.action??""),permissionCode=String(body.permission_code??"");
  if(!uuid.test(tenantId)||!uuid.test(userId)||!uuid.test(companyId)) return json({error:"Проверьте группу, пользователя и компанию."},400);
  if(!["list","grant","revoke"].includes(action)) return json({error:"Неизвестная операция."},400);
  if(action!=="list"&&!/^[a-z][a-z0-9_.]{1,127}$/.test(permissionCode)) return json({error:"Выберите разрешение."},400);
  const {data,error}=await admin.rpc("nexus_manage_user_permission",{
    p_tenant_id:tenantId,p_user_id:userId,p_company_id:companyId,
    p_permission_code:permissionCode||null,p_action:action,p_actor_user_id:authData.user.id
  });
  if(error){
    const denied=error.code==="42501";
    return json({error:denied?"Недостаточно прав для управления дополнительными разрешениями.":error.message?.includes("действующего доступа")?error.message:"Не удалось изменить дополнительные разрешения.",error_code:error.code??"DATABASE_ERROR"},denied?403:400);
  }
  return json(data??{success:true});
});