import {database} from './database';
import {defaultSolarCatalog,sizeSolar,solarMaterialCalculation,validateSolarCatalog,type SolarCatalog} from '@/shared/solar';
import {calculate} from './pricing';
import {products} from './catalog';
import {planDefinitions,type ServicePlan} from '@/shared/service-plans';

export async function solarCatalog():Promise<SolarCatalog>{
 const row=await database().prepare("SELECT data FROM settings WHERE id='solar-sizing'").first<{data:string}>();
 return row?validateSolarCatalog(JSON.parse(row.data)):structuredClone(defaultSolarCatalog);
}
export async function solarEstimate(plan:ServicePlan){
 const catalog=await solarCatalog();
 const result=sizeSolar(plan.answers,catalog);
 const availableMaterials=[...catalog.inverters,...catalog.lithium,...catalog.tubular,catalog.panel,catalog.panel625!,...catalog.accessories].map(part=>({id:part.id,name:part.name,unit:part.unit,unitPrice:part.price,quantity:0,total:part.price===null?null:0}));
 return result.ready?{...result,availableMaterials,calculation:solarMaterialCalculation(result.calculation,plan.quantities,availableMaterials)}:result;
}

export async function planCalculation(plan:ServicePlan){
 if(plan.service!=='solar')return calculate([{id:`service-${planDefinitions[plan.service].index}`,quantity:1}],await products());
 const result=await solarEstimate(plan);
 return result.ready?result.calculation:calculate([{id:'service-6',quantity:1}],[]);
}
