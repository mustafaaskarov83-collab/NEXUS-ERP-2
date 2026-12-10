import { createClient } from "npm:@supabase/supabase-js@2";
const corsHeaders={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS"};
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...corsHeaders,"Content-Type":"application/json"}});
Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:corsHeaders});
 if(req.method!=="POST")return json({error:"Method not allowed"},405);
 const authHeader=req.headers.get("Authorization")??"",token=authHeader.replace(/^Bearer\s+/i,"");
 if(!token||token===authHeader)return json({error:"Authentication required"},401);
 const url=Deno.env.get("SUPABASE_URL"),serviceKey=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
 if(!url||!serviceKey)return json({error:"Server configuration unavailable"},500);
 const admin=createClient(url,serviceKey,{auth:{autoRefreshToken:false,persistSession:false}});
 const {data:authData,error:authError}=await admin.auth.getUser(token);
 if(authError||!authData.user)return json({error:"Invalid session"},401);
 let body:Record<string,unknown>;try{body=await req.json();}catch{return json({error:"Invalid JSON body"},400);}
 const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
 const tenantId=String(body.tenant_id??""),action=String(body.action??"list");
 if(!uuid.test(tenantId))return json({error:"Valid tenant_id is required"},400);
 if(action==="list"){
  const {data,error}=await admin.rpc("nexus_hr_list_staffing_positions",{p_tenant_id:tenantId,p_actor_user_id:authData.user.id});
  if(error){const denied=error.code==="42501";return json({error:denied?"Нет прав на просмотр штатного расписания.":"Не удалось загрузить штатное расписание."},denied?403:400);}
  return json(data??{success:false,error:"Empty response"});
 }
 if(action==="create_position"){
  const {data,error}=await admin.rpc("nexus_hr_create_position",{p_tenant_id:tenantId,p_actor_user_id:authData.user.id,
   p_company_id:body.company_id?String(body.company_id):null,p_code:String(body.code??""),p_name:String(body.name??"")});
  if(error){const denied=error.code==="42501";return json({error:denied?"Нет прав на создание должностей.":"Не удалось создать должность. Проверьте код и название."},denied?403:400);}
  return json(data??{success:false,error:"Empty response"});
 }
 if(action==="save"||action==="archive"){
  const id=body.staffing_position_id==null?null:String(body.staffing_position_id);
  if(id&&!uuid.test(id))return json({error:"Invalid staffing_position_id"},400);
  const {data,error}=await admin.rpc("nexus_hr_manage_staffing_position",{
   p_tenant_id:tenantId,p_actor_user_id:authData.user.id,p_action:action==="archive"?"archive":(id?"update":"create"),
   p_staffing_position_id:id,p_company_id:body.company_id?String(body.company_id):null,
   p_department_unit_id:body.department_unit_id?String(body.department_unit_id):null,
   p_subdivision_unit_id:body.subdivision_unit_id?String(body.subdivision_unit_id):null,
   p_position_id:body.position_id?String(body.position_id):null,
   p_approved_units:body.approved_units==null||body.approved_units===""?null:Number(body.approved_units),
   p_reference_salary:body.reference_salary==null||body.reference_salary===""?null:Number(body.reference_salary),
   p_status:body.status==null?null:String(body.status),p_reason:body.reason==null?null:String(body.reason)
  });
  if(error){const denied=error.code==="42501",conflict=error.code==="23514";return json({error:denied?"Нет прав на изменение штатного расписания.":conflict?(error.message||"Изменение противоречит занятым штатным единицам."):"Не удалось сохранить штатную позицию. Проверьте введённые данные."},denied?403:400);}
  return json(data??{success:false,error:"Empty response"});
 }
 return json({error:"Unsupported action"},400);
});