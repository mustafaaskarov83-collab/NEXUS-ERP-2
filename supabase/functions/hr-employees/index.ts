import { createClient } from "npm:@supabase/supabase-js@2";
const corsHeaders = {"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS"};
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...corsHeaders,"Content-Type":"application/json"}});
Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS") return new Response("ok",{headers:corsHeaders});
 if(req.method!=="POST") return json({error:"Method not allowed"},405);
 const authHeader=req.headers.get("Authorization")??"";
 const token=authHeader.replace(/^Bearer\s+/i,"");
 if(!token||token===authHeader) return json({error:"Authentication required"},401);
 const url=Deno.env.get("SUPABASE_URL"),serviceKey=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
 if(!url||!serviceKey) return json({error:"Server configuration unavailable"},500);
 const admin=createClient(url,serviceKey,{auth:{autoRefreshToken:false,persistSession:false}});
 const {data:authData,error:authError}=await admin.auth.getUser(token);
 if(authError||!authData.user) return json({error:"Invalid session"},401);
 let body:Record<string,unknown>;
 try{body=await req.json();}catch{return json({error:"Invalid JSON body"},400);}
 const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
 const tenantId=String(body.tenant_id??"");
 if(!uuid.test(tenantId)) return json({error:"Valid tenant_id is required"},400);
 const linkableOnly=body.linkable_only===true;
 const rpcName=linkableOnly?"nexus_hr_list_linkable_employees":"nexus_hr_list_employees";
 const rpcArgs=linkableOnly
  ? {p_tenant_id:tenantId,p_actor_user_id:authData.user.id}
  : {p_tenant_id:tenantId,p_actor_user_id:authData.user.id,p_company_id:body.company_id==null||body.company_id===""?null:String(body.company_id)};
 const {data,error}=await admin.rpc(rpcName,rpcArgs);
 if(error){const denied=error.code==="42501";return json({error:denied?"Недостаточно прав для просмотра кадровых данных.":"Не удалось загрузить список сотрудников."},denied?403:400);}
 return json(data??{success:true,employees:[]});
});