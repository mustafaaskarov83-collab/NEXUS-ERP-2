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
 let body:Record<string,unknown>;try{body=await req.json();}catch{return json({error:"Invalid JSON body"},400);}
 const tenantId=String(body.tenant_id??""),loginName=String(body.login_name??"").trim().toLowerCase();
 const displayName=String(body.display_name??"").trim().slice(0,160),companyId=String(body.company_id??"");
 const employeeId=String(body.employee_id??""),roleCode=String(body.role_code??"employee");
 const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
 if(!uuid.test(tenantId)||!uuid.test(companyId)||!uuid.test(employeeId)) return json({error:"Выберите компанию и сотрудника из списка."},400);
 if(!/^[a-z0-9][a-z0-9._-]{1,30}[a-z0-9]$/.test(loginName)||loginName.includes("..")) return json({error:"Некорректный логин."},400);
 if(!displayName) return json({error:"Укажите имя пользователя."},400);
 if(!["employee","company_admin"].includes(roleCode)) return json({error:"Недопустимая роль."},400);
 const {data:allowed,error:permissionError}=await admin.rpc("nexus_can_invite_group_user",{p_tenant_id:tenantId,p_actor_user_id:authData.user.id});
 if(permissionError) return json({error:"Не удалось проверить права доступа."},500);
 if(allowed!==true) return json({error:"Недостаточно прав для создания пользователя группы."},403);
 const authEmail=loginName+"@accounts.nexus.invalid";
 const temporaryPassword="Nx-"+crypto.randomUUID()+"-aA9!";
 const {data:created,error:createError}=await admin.auth.admin.createUser({email:authEmail,password:temporaryPassword,email_confirm:true,user_metadata:{display_name:displayName,login_type:"username"}});
 if(createError||!created.user){
  console.error("create-group-user: Auth user creation failed",{
   code:createError?.code??null,status:createError?.status??null,message:createError?.message??"No user returned"
  });
  const authMessage=(createError?.message??"").toLowerCase();
  const duplicate= createError?.code==="email_exists"
   || authMessage.includes("already been registered")
   || authMessage.includes("already exists")
   || authMessage.includes("email_exists");
  if(duplicate) return json({error:"Этот логин уже занят. Выберите другой логин."},409);
  return json({
   error:"Supabase не смог создать учётную запись. Повторите попытку; если ошибка повторится, передайте администратору код ACCOUNT_CREATE_FAILED.",
   code:"ACCOUNT_CREATE_FAILED"
  },500);
 }
 const {data:membershipId,error:registerError}=await admin.rpc("nexus_register_username_group_user",{
  p_tenant_id:tenantId,p_user_id:created.user.id,p_login_name:loginName,p_auth_email:authEmail,
  p_display_name:displayName,p_company_id:companyId,p_employee_id:employeeId,p_role_code:roleCode,p_actor_user_id:authData.user.id
 });
 if(registerError||!membershipId){
  await admin.auth.admin.deleteUser(created.user.id);
  if(registerError?.code==="42501") return json({error:"Недостаточно прав или доступ отозван."},403);
  if(registerError?.code==="23505") return json({error:"Этот сотрудник уже связан с учётной записью."},409);
  if(registerError?.code==="22023") return json({error:"У сотрудника нет активной работы в выбранной компании."},400);
  return json({error:"Не удалось завершить создание учётной записи. Изменения отменены."},400);
 }
 return json({success:true,user_id:created.user.id,tenant_membership_id:membershipId,login_name:loginName,display_name:displayName,temporary_password:temporaryPassword,must_change_password:true,employee_linked:true},201);
});