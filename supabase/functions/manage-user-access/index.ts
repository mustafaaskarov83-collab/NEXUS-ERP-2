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
  let body:{action?:string;tenant_id?:string;user_id?:string;company_id?:string;reason?:string};
  try{body=await req.json();}catch{return json({error:"Invalid JSON body"},400);}
  const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  const tenantId=String(body.tenant_id??""),userId=String(body.user_id??"");
  const companyId=body.company_id==null?null:String(body.company_id);
  const action=String(body.action??""),reason=String(body.reason??"").trim();
  if(!uuid.test(tenantId)||!uuid.test(userId)) return json({error:"Проверьте группу и пользователя."},400);
  if(companyId!==null&&!uuid.test(companyId)) return json({error:"Некорректная компания."},400);
  if(!["block_group","unblock_group","revoke_company","restore_company","history"].includes(action)) return json({error:"Неизвестная операция."},400);
  if(action!=="history"&&(!reason||reason.length>500)) return json({error:"Укажите причину (до 500 символов)."},400);
  if(action==="history"){
    const {data,error}=await admin.rpc("nexus_get_user_access_history",{p_tenant_id:tenantId,p_user_id:userId,p_actor_user_id:authData.user.id});
    if(error)return json({error:error.code==="42501"?"Недостаточно прав для просмотра истории.":"Не удалось загрузить историю."},error.code==="42501"?403:400);
    return json({success:true,events:data??[]});
  }
  const {data,error}=await admin.rpc("nexus_manage_user_access",{
    p_tenant_id:tenantId,p_user_id:userId,p_company_id:companyId,
    p_action:action,p_reason:reason,p_actor_user_id:authData.user.id
  });
  if(error){
    const denied=error.code==="42501",conflict=error.code==="23505";
    return json({error:denied?"Недостаточно прав или операция запрещена для этой учётной записи.":conflict?"Доступ уже заблокирован.":"Не удалось изменить доступ. Изменения не сохранены.",error_code:error.code??"DATABASE_ERROR"},denied?403:conflict?409:400);
  }
  if(action==="block_group"){
    await admin.auth.admin.signOut(userId,"global");
  }
  return json({success:true,...data});
});